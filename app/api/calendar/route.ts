import {NextRequest,NextResponse} from 'next/server'
import {config,db,checkPassword,session,isAdmin,rate,hash,token,findPrivate,submissionColumns,CalendarServiceError} from '@/lib/calendar/public-server'
import {cleanDraft,uuid,type Submission} from '@/lib/calendar/public-model'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const cookie='os_calendar_admin'
function json(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})}
function fail(error:string,status=400){return json({error},status)}
function id(v:unknown):v is string{return typeof v==='string'&&uuid.test(v)}
function expectedRevision(v:unknown):v is number{return typeof v==='number'&&Number.isInteger(v)&&v>0}
function ip(req:NextRequest){return hash((req.headers.get('x-vercel-forwarded-for')??req.headers.get('x-forwarded-for')??'unknown').split(',')[0].trim())}
function authorized(req:NextRequest){return isAdmin(req.cookies.get(cookie)?.value)}
export async function GET(){try{return json(await config())}catch(e){const code=e instanceof CalendarServiceError?e.code:'UNEXPECTED_SERVER_ERROR';console.error('Calendar config unavailable',{code});return json({error:'Calendar service temporarily unavailable.',code},503)}}
export async function POST(req:NextRequest){
  try{
    const origin=req.headers.get('origin')
    const host=req.headers.get('host')
    if(!origin||!host||new URL(origin).host!==host||!req.headers.get('content-type')?.startsWith('application/json'))return fail('Invalid request origin.',403)
    if(Number(req.headers.get('content-length')??0)>600000)return fail('Calendar too large.',413)
    const body=await req.text();if(body.length>600000)return fail('Calendar too large.',413)
    let p;try{p=JSON.parse(body)}catch{return fail('Invalid request.')}
    if(!p||typeof p!=='object')return fail('Invalid request.')
    const action=p.action
    if(action==='login'){
      if(!await rate('admin-global',40,600)||!await rate('admin:'+ip(req),5,600))return fail('Too many attempts. Try again later.',429)
      if(typeof p.password!=='string'||p.password.length>200||!checkPassword(p.password))return fail('Incorrect password.',401)
      const r=json({ok:true});r.cookies.set(cookie,session(),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:8*3600});return r
    }
    if(action==='logout'){const r=json({ok:true});r.cookies.delete(cookie);return r}
    if(action==='submit'){
      if(!await rate('submit:'+ip(req),15,3600))return fail('Too many submissions. Try later.',429)
      let draft;try{draft=cleanDraft(p.calendar,await config())}catch(e){return fail(e instanceof Error?e.message:'Invalid calendar.')}
      const edit=token()
      const r=await db().from('calendar_submissions').insert({...draft,edit_token_hash:hash(edit)}).select(submissionColumns).single()
      if(r.error)return fail(r.error.code==='23505'?'This school already has a submission for this year and type. Use its private edit link or contact an administrator.':'Unable to submit. Check calendar rules and try again.',r.error.code==='23505'?409:400)
      return json({calendar:r.data,edit},201)
    }
    if(action==='lookup'||action==='resubmit'){
      if(!await rate('private:'+ip(req),90,600))return fail('Too many requests. Try later.',429)
      if(!id(p.id)||typeof p.edit!=='string')return fail('Invalid private link.',404)
      const c=await findPrivate(p.id,p.edit);if(!c)return fail('Invalid private link.',404)
      if(action==='lookup')return json({calendar:c})
      if(c.status==='PENDING'||p.revision!==c.revision)return fail('Calendar is locked or was updated. Reopen your link.',409)
      let draft;try{draft=cleanDraft(p.calendar,await config())}catch(e){return fail(e instanceof Error?e.message:'Invalid calendar.')}
      if(draft.program_id!==c.program_id||draft.school_year_id!==c.school_year_id||draft.calendar_type_id!==c.calendar_type_id)return fail('Calendar identity cannot change.')
      const r=await db().from('calendar_submissions').update({...draft,status:'PENDING',review_notes:null,reviewed_at:null}).eq('id',c.id).eq('edit_token_hash',hash(p.edit)).eq('revision',c.revision).eq('status',c.status).select(submissionColumns).maybeSingle()
      if(r.error||!r.data)return fail('Could not resubmit. Refresh and check current status.',409)
      return json({calendar:r.data})
    }
    if(!authorized(req))return fail('Administrator password required.',401)
    if(action==='admin-list'){
      const s=db(),[r,c]=await Promise.all([s.from('calendar_submissions').select(submissionColumns).order('submitted_at',{ascending:false}).limit(1000),config(true)])
      if(r.error)return fail('Unable to load submissions.',503)
      return json({calendars:r.data as Submission[],config:c})
    }
    if(action==='review'){
      if(!id(p.id)||!expectedRevision(p.revision)||!['APPROVED','CHANGES_REQUESTED'].includes(p.status)||typeof p.notes!=='string'||p.notes.length>2000||(p.status==='CHANGES_REQUESTED'&&!p.notes.trim()))return fail('Enter valid review details.')
      const r=await db().from('calendar_submissions').update({status:p.status,review_notes:p.notes.trim()||null}).eq('id',p.id).eq('revision',p.revision).eq('status','PENDING').select(submissionColumns).maybeSingle()
      if(r.error||!r.data)return fail('Review not saved. The calendar may have changed or failed a calendar requirement.',409)
      return json({calendar:r.data})
    }
    if(action==='rotate'){
      if(!id(p.id)||!expectedRevision(p.revision))return fail('Invalid calendar.')
      const edit=token(),r=await db().from('calendar_submissions').update({edit_token_hash:hash(edit)}).eq('id',p.id).eq('revision',p.revision).select('id').maybeSingle()
      if(r.error||!r.data)return fail('Could not reset link.',409)
      return json({id:p.id,edit})
    }
    if(action==='school'){
      if(typeof p.name!=='string'||!p.name.trim()||p.name.length>200||typeof p.active!=='boolean')return fail('Invalid school details.')
      const fields={name:p.name.trim(),active:p.active}
      const s=db(),r=p.id===null?s.from('programs').insert(fields):id(p.id)?s.from('programs').update(fields).eq('id',p.id):null
      if(!r)return fail('Invalid school.')
      const result=await r.select('id,name,active').single()
      if(result.error)return fail('Unable to save school. Check for duplicate names.')
      return json({school:result.data})
    }
    return fail('Unknown action.')
  }catch{return fail('Calendar service temporarily unavailable.',503)}
}
