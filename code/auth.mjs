import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
export const digest=x=>createHash('sha256').update(x).digest('hex');
export function passwordHash(value){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(value,salt,32).toString('hex');}
export function passwordMatches(value,stored){const [salt,hex]=stored.split(':');return typeof value==='string'&&value.length<=128&&timingSafeEqual(Buffer.from(hex,'hex'),scryptSync(value,salt,32));}
export const randomToken=()=>randomBytes(32).toString('hex');

