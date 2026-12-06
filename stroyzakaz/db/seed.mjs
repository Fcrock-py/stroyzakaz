import {passwordHash} from '../auth.mjs';
import {day} from '../rules.mjs';
export function seed(db){
 const now=Date.now(),run=(s,...p)=>db.prepare(s).run(...p);
 for(const [id,login,name,role]of [[1,'dispatcher@prorab.test','Диспетчер 01','dispatcher'],[2,'dispatcher2@prorab.test','Диспетчер 02','dispatcher'],[3,'manager@prorab.test','Руководитель стенда','manager']])run('INSERT INTO users VALUES(?,?,?,?,?)',id,login,name,role,passwordHash('Prorab-demo-2026!'));
 for(let i=1;i<=12;i++)run('INSERT INTO clients VALUES(?,?,?)',i,'DEMO-'+String(i).padStart(3,'0'),'Демо-заказчик '+String(i).padStart(2,'0'));
 const titles=['Отделка учебного офиса','Монтаж перегородок','Ремонт демо-павильона','Подготовка учебного склада','Устройство покрытия','Обновление входной группы'];
 const states=['new','planned','active','paused','completed','new','active','planned','cancelled','new'];
 for(let i=1;i<=30;i++){
  const status=states[(i-1)%states.length],dueOffset=[-5,-2,2,4,8,14][i%6],assignee=i%5===0?null:(i%2+1),archived=i===9||i===29;
  run('INSERT INTO orders(id,title,address,client_id,start_date,due_date,priority,status,assignee_id,created_by,created_at,updated_at,archived_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',i,titles[(i-1)%6]+' · объект '+String(i).padStart(2,'0'),'Учебный город, Тестовая улица, участок '+i,i%12+1,day(dueOffset-14),day(dueOffset),i%4===0?'high':'normal',status,assignee,1,now-i*3600000,now-i*1200000,archived?now-i*60000:null);
  for(let pos=1;pos<=3;pos++){const st=status==='completed'?'done':['active','paused'].includes(status)?(pos===1?'done':pos===2?'doing':'pending'):'pending';run('INSERT INTO stages(order_id,position,title,due_date,status,completed_at) VALUES(?,?,?,?,?,?)',i,pos,['Подготовка площадки','Основные работы','Приёмка результата'][pos-1],day(dueOffset-(3-pos)*4),st,st==='done'?now-i*3600000:null);}
  run('INSERT INTO events(order_id,actor_id,action,reason,details,created_at) VALUES(?,?,?,?,?,?)',i,1,'created','Синтетическая запись учебного стенда',JSON.stringify({status}),now-i*3600000);
 }
}

