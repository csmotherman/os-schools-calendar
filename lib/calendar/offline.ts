import { generateCalendarDays } from './generate'
import schools from '../../data/programs/schools.json'
export const calendarTypes = ['4-Day Part Day', '4-Day Full Day', '5-Day Part Day', '5-Day Full Day'] as const
export const activities = ['Half Day', 'Conference', 'Professional Learning', 'Home Visit', 'Break'] as const
export type CalendarType = typeof calendarTypes[number]
export type Activity = typeof activities[number]
export type Day = { date: string; in_session: boolean; activities: Activity[]; notes: string }
export type Calendar = { version: 1; id: string; name: string; school: string; year: string; type: CalendarType; start: string; end: string; weekdays: number[]; days: Day[]; status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED'; reviewNotes: string }
export const schoolNames = schools
export function allowed(activity: Activity, session: boolean) { return activity === 'Half Day' ? session : activity === 'Break' ? !session : true }
export function validDate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0,10) === s
}
export function buildCalendar(input: Pick<Calendar,'name'|'school'|'year'|'type'|'start'|'end'|'weekdays'>, id: string): Calendar {
  const {name,school,year,type,start,end,weekdays} = input
  const y = Number(year.slice(0,4))
  if (!name.trim() || name.length > 200 || !schools.includes(school) || !/^\d{4}-\d{4}$/.test(year) || Number(year.slice(5)) !== y+1 || !calendarTypes.includes(type)) throw Error('Complete the required calendar details.')
  if (!validDate(start) || !validDate(end) || start > end || start < y+'-07-01' || end > (y+1)+'-06-30') throw Error('Choose a valid date range within the selected July–June school year.')
  if (weekdays.length !== Number(type[0]) || new Set(weekdays).size !== weekdays.length || weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)) throw Error('Select the number of weekdays required by your calendar type.')
  return {version:1,id,name:name.trim(),school,year,type,start,end,weekdays,days:generateCalendarDays({startDate:start,endDate:end,sessionWeekdays:weekdays}).map(d=>({...d,activities:[],notes:''})),status:'DRAFT',reviewNotes:''}
}
export function parseCalendar(raw: unknown): Calendar {
  if (!raw || typeof raw !== 'object') throw Error('Not a calendar file.')
  const c=raw as Calendar
  if(c.version!==1 || typeof c.id!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(c.id) || typeof c.name!=='string' || typeof c.school!=='string' || typeof c.year!=='string' || typeof c.type!=='string' || typeof c.start!=='string' || typeof c.end!=='string' || !Array.isArray(c.weekdays) || !Array.isArray(c.days) || !['DRAFT','PENDING','APPROVED','CHANGES_REQUESTED'].includes(c.status) || typeof c.reviewNotes!=='string' || c.reviewNotes.length>2000) throw Error('Invalid calendar file.')
  const base=buildCalendar(c,c.id)
  if(c.days.length!==base.days.length) throw Error('Calendar dates are incomplete.')
  const days=c.days.map((d,i)=>{
    if(!d || d.date!==base.days[i].date || typeof d.in_session!=='boolean' || !Array.isArray(d.activities) || new Set(d.activities).size!==d.activities.length || d.activities.some(a=>!activities.includes(a)||!allowed(a,d.in_session)) || typeof d.notes!=='string' || d.notes.length>1000) throw Error('Invalid calendar day: '+base.days[i].date)
    return {date:d.date,in_session:d.in_session,activities:[...d.activities],notes:d.notes}
  })
  return {...base,days,status:c.status,reviewNotes:c.reviewNotes}
}
