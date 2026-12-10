import 'server-only'
import {createClient} from '@supabase/supabase-js'
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import type {Config,Submission} from './public-model'
export const submissionColumns='id,submitter_name,program_id,school_year_id,calendar_type_id,start_date,end_date,session_weekdays,days,status,revision,submitted_at,reviewed_at,review_notes'
export class CalendarServiceError extends Error { constructor(public readonly code:string){super(code)} }
export function db(){
  const url=(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://juusuiquzqoekwdklacy.supabase.co').trim()
  const key=(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim()
  if(!key)throw new CalendarServiceError('MISSING_SERVER_KEY')
  if(url.replace(/\/$/,'')!=='https://juusuiquzqoekwdklacy.supabase.co')throw new CalendarServiceError('WRONG_DATABASE_URL')
  if(!key.startsWith('sb_secret_')){
    try{const claims=JSON.parse(Buffer.from(key.split('.')[1]??'','base64url').toString('utf8'));if(claims.role!=='service_role'||(claims.ref&&claims.ref!=='juusuiquzqoekwdklacy'))throw Error('Invalid key')}catch{throw new CalendarServiceError('INVALID_SERVER_KEY')}
  }
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,cache:'no-store'})}})
}
export async function config(includeInactive=false):Promise<Config>{
  const s=db()
  const programs=s.from('programs').select('id,name,active').order('name')
  const r=await Promise.all([includeInactive?programs:programs.eq('active',true),s.from('school_years').select('id,name,start_date,end_date').eq('active',true).order('start_date',{ascending:false}),s.from('calendar_types').select('id,name,days_per_week').eq('active',true).order('display_order'),s.from('activity_types').select('id,name,allowed_when_in_session,allowed_when_not_in_session').eq('active',true).order('display_order'),s.from('blocked_dates').select('school_year_id,date,name,restriction_type').eq('active',true),s.from('requirements').select('id,school_year_id,calendar_type_id,metric_type,activity_type_id,minimum_count,maximum_count,severity').eq('active',true)])
  const failed=r.findIndex(x=>x.error)
  if(failed>=0){const e=r[failed].error;console.error('Calendar reference query failed',{table:['programs','school_years','calendar_types','activity_types','blocked_dates','requirements'][failed],code:e?.code,status:r[failed].status});throw new CalendarServiceError(r[failed].status===401||e?.code==='PGRST301'?'DATABASE_KEY_REJECTED':r[failed].status===403||e?.code==='42501'?'DATABASE_PERMISSION_DENIED':r[failed].status===0?'DATABASE_NETWORK_ERROR':'DATABASE_QUERY_FAILED')}
  return {programs:r[0].data,years:r[1].data,types:r[2].data,activities:r[3].data,blocked:r[4].data,requirements:r[5].data} as Config
}
export function token(){return randomBytes(32).toString('hex')}
export function hash(s:string){return createHash('sha256').update(s).digest('hex')}
function safeEqual(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
function adminSecret(){const p=process.env.CALENDAR_ADMIN_PASSWORD,k=process.env.CALENDAR_SESSION_SECRET;if(!p||!k||k.length<32)throw Error('Admin is not configured.');return {p,k}}
function signature(value:string){const {p,k}=adminSecret();return createHmac('sha256',k).update(hash(p)+':'+value).digest('hex')}
export function checkPassword(p:string){return safeEqual(hash(p),hash(adminSecret().p))}
export function session(){const v=String(Date.now()+8*3600000)+'.'+token();return v+'.'+signature(v)}
export function isAdmin(cookie:string|undefined){if(!cookie)return false;try{const [exp,nonce,sig,...rest]=cookie.split('.');return !rest.length&&/^[0-9]+$/.test(exp)&&Number(exp)>Date.now()&&Number(exp)<=Date.now()+8*3600000&&/^[0-9a-f]{64}$/.test(nonce)&&safeEqual(sig??'',signature(exp+'.'+nonce))}catch{return false}}
export async function rate(bucket:string,limit:number,seconds:number){const r=await db().rpc('calendar_rate_limit',{p_bucket:bucket,p_limit:limit,p_seconds:seconds});if(r.error)throw Error('Request temporarily unavailable.');return r.data===true}
export async function findPrivate(id:string,edit:string):Promise<Submission|null>{
  if(!/^[0-9a-f]{64}$/.test(edit))return null
  const r=await db().from('calendar_submissions').select(submissionColumns).eq('id',id).eq('edit_token_hash',hash(edit)).maybeSingle()
  if(r.error)throw Error('Calendar lookup unavailable.')
  return r.data as Submission|null
}
