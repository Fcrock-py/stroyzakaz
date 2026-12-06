export const STATES={new:'Новый',planned:'Запланирован',active:'В работе',paused:'Приостановлен',completed:'Завершён',cancelled:'Отменён'};
export const STAGES={pending:'Не начат',doing:'Выполняется',done:'Выполнен'};
export const fail=(status,message,fields)=>{throw Object.assign(Error(message),{status,fields});};
export const today=()=>new Date().toISOString().slice(0,10);
export const day=(offset=0)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
export function reason(x){if(typeof x!=='string'||x.trim().length<8||x.trim().length>600)fail(400,'Укажите причину: от 8 до 600 символов.',{reason:'От 8 до 600 символов.'});return x.trim();}
export function date(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;}
export function orderInput(x){
 const fields={};for(const [key,min,max]of [['title',5,100],['address',8,180]])if(typeof x[key]!=='string'||x[key].trim().length<min||x[key].trim().length>max)fields[key]='От '+min+' до '+max+' символов.';
 if(!Number.isSafeInteger(Number(x.client_id))||Number(x.client_id)<1)fields.client_id='Выберите демо-заказчика.';
 if(!date(x.start_date))fields.start_date='Укажите корректную дату.';if(!date(x.due_date))fields.due_date='Укажите корректную дату.';
 if(!fields.start_date&&!fields.due_date&&x.due_date<x.start_date)fields.due_date='Срок не может быть раньше начала.';
 if(!['normal','high'].includes(x.priority))fields.priority='Выберите приоритет.';
 if(Object.keys(fields).length)fail(400,'Проверьте выделенные поля.',fields);
 return {title:x.title.trim(),address:x.address.trim(),client_id:Number(x.client_id),start_date:x.start_date,due_date:x.due_date,priority:x.priority};
}
export function canEdit(user,order){return !order.archived_at&&!['completed','cancelled'].includes(order.status)&&(user.role==='manager'||order.assignee_id===user.id);}
export function transitions(user,order){
 if(!canEdit(user,order))return user.role==='manager'&&!order.archived_at&&order.status==='completed'?['active']:[];
 const map={new:['planned'],planned:['active'],active:['paused','completed'],paused:['active']};return [...(map[order.status]||[]),...(user.role==='manager'?['cancelled']:[])];
}
export function pagination(q){const page=Number(q.page||1),size=Number(q.size||10);if(!Number.isInteger(page)||page<1||page>10000||![10,20].includes(size))fail(400,'Некорректная страница или размер.');return {page,size};}

