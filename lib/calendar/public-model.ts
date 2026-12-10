import {generateCalendarDays} from './generate'
import {evaluateRequirements} from './summary'
import type {RequirementInput} from './summary'
import type {BlockedDateRestriction} from '@/types/database'
export type Program={id:string;name:string;active:boolean}
export type Year={id:string;name:string;start_date:string;end_date:string}
export type CalendarType={id:string;name:string;days_per_week:number}
export type Activity={id:string;name:string;allowed_when_in_session:boolean;allowed_when_not_in_session:boolean}
export type Blocked={school_year_id:string;date:string;name:string;restriction_type:BlockedDateRestriction}
export type Requirement=RequirementInput & {school_year_id:string;calendar_type_id:string}
export type Config={programs:Program[];years:Year[];types:CalendarType[];activities:Activity[];blocked:Blocked[];requirements:Requirement[]}
export type Day={date:string;in_session:boolean;activity_type_ids:string[];notes:string}
export type Draft={submitter_name:string;program_id:string;school_year_id:string;calendar_type_id:string;start_date:string;end_date:string;session_weekdays:number[];days:Day[]}
export type Submission=Draft & {id:string;status:'PENDING'|'APPROVED'|'CHANGES_REQUESTED';revision:number;submitted_at:string;reviewed_at:string|null;review_notes:string|null}
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function validDate(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s}
export function generateDraft(input:Omit<Draft,'days'>,config:Config):Draft{
  const y=config.years.find(x=>x.id===input.school_year_id),t=config.types.find(x=>x.id===input.calendar_type_id)
  if(!y||!t||!config.programs.some(x=>x.id===input.program_id&&x.active)||!input.submitter_name.trim()||input.submitter_name.length>200)throw Error('Complete all calendar details.')
  if(!validDate(input.start_date)||!validDate(input.end_date)||input.start_date>input.end_date||input.start_date<y.start_date||input.end_date>y.end_date||(Date.parse(input.end_date)-Date.parse(input.start_date))/86400000>370)throw Error('Select a valid date range within the school year.')
  const wd=input.session_weekdays
  if(wd.length!==t.days_per_week||new Set(wd).size!==wd.length||wd.some(x=>!Number.isInteger(x)||x<0||x>6))throw Error('Select exactly '+t.days_per_week+' normal weekdays.')
  return {...input,submitter_name:input.submitter_name.trim(),days:generateCalendarDays({startDate:input.start_date,endDate:input.end_date,sessionWeekdays:wd,blockedDates:config.blocked.filter(b=>b.school_year_id===y.id)}).map(d=>({...d,activity_type_ids:[],notes:''}))}
}
export function requirementResults(draft:Draft,config:Config){return evaluateRequirements(draft.days,config.requirements.filter(r=>r.school_year_id===draft.school_year_id&&r.calendar_type_id===draft.calendar_type_id))}
export function cleanDraft(raw:unknown,config:Config):Draft{
  if(!raw||typeof raw!=='object')throw Error('Invalid calendar.')
  const d=raw as Draft
  if(typeof d.submitter_name!=='string'||![d.program_id,d.school_year_id,d.calendar_type_id].every(x=>typeof x==='string'&&uuid.test(x))||typeof d.start_date!=='string'||typeof d.end_date!=='string'||!Array.isArray(d.session_weekdays)||!Array.isArray(d.days))throw Error('Invalid calendar details.')
  const base=generateDraft({submitter_name:d.submitter_name,program_id:d.program_id,school_year_id:d.school_year_id,calendar_type_id:d.calendar_type_id,start_date:d.start_date,end_date:d.end_date,session_weekdays:d.session_weekdays},config)
  if(d.days.length!==base.days.length)throw Error('Calendar must contain every date.')
  const days=d.days.map((day,i)=>{
    if(!day||day.date!==base.days[i].date||typeof day.in_session!=='boolean'||!Array.isArray(day.activity_type_ids)||new Set(day.activity_type_ids).size!==day.activity_type_ids.length||typeof day.notes!=='string'||day.notes.length>1000)throw Error('Invalid day '+base.days[i].date)
    const blocked=config.blocked.find(b=>b.school_year_id===d.school_year_id&&b.date===day.date)
    if(blocked&&(day.in_session||(blocked.restriction_type==='NO_ACTIVITY'&&day.activity_type_ids.length)))throw Error('Blocked date '+day.date)
    for(const id of day.activity_type_ids){const a=config.activities.find(x=>x.id===id);if(!a||!(day.in_session?a.allowed_when_in_session:a.allowed_when_not_in_session))throw Error('Invalid activity on '+day.date)}
    return {date:day.date,in_session:day.in_session,activity_type_ids:day.activity_type_ids,notes:day.notes}
  })
  const result={...base,days}
  if(requirementResults(result,config).some(r=>r.severity==='BLOCK'&&!r.passes))throw Error('Resolve blocking calendar requirements before submitting.')
  return result
}
