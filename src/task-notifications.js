/** THETAVEGA task push: persistent Neon inbox + Expo/FCM system notification.
 * Only Expo push tokens stored in user_push_tokens are used here.
 * Expo success means accepted for delivery, not guaranteed displayed on device.
 */
import {query} from './db.js';
const PUSH_URL='https://exp.host/--/api/v2/push/send';
export const isExpoPushToken = x => /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(String(x||''));
const chunk = (xs,n) => Array.from({length:Math.ceil(xs.length/n)},(_,i)=>xs.slice(i*n,(i+1)*n));

export function makePushMessage(token,{taskId=null,taskTitle='',type='TASK_ASSIGNED'}={}){
  return {
    to:token,
    title:type==='TEST_PUSH'?'THETAVEGA · Test notification':'THETAVEGA · New task assigned',
    body:type==='TEST_PUSH'?'Push notifications are working on this Android device.':'You have a new assigned task. Tap to view My Tasks.',
    priority:'high', sound:'default',channelId:'tasks',ttl:3600,
    data:{type,screen:'Tasks',...(taskId?{task_id:String(taskId)}:{})}
  };
}

async function postExpo(messages){
  const response=await fetch(PUSH_URL,{
    method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify(messages),signal:AbortSignal.timeout(4800)
  });
  if(!response.ok)throw new Error(`Expo HTTP ${response.status}`);
  const json=await response.json();
  if(json.errors?.length)throw new Error('Expo rejected the push request');
  return Array.isArray(json.data)?json.data:[json.data];
}

async function sendToUser(userId,info){
  const {rows}=await query('SELECT token FROM user_push_tokens WHERE user_id=$1',[userId]);
  const tokens=rows.map(x=>x.token).filter(isExpoPushToken);
  if(!tokens.length)return {registered_devices:0,accepted:0,rejected:0};
  let accepted=0,rejected=0;
  for(const tokenBatch of chunk(tokens,100)){
    const messages=tokenBatch.map(token=>makePushMessage(token,info));
    let tickets;
    try{tickets=await postExpo(messages);}
    catch(e){
      // Don't expose device tokens or task contents in logs.
      console.warn('Task push delivery request failed:',e.message);
      rejected+=messages.length;continue;
    }
    for(let i=0;i<tokenBatch.length;i++){
      const ticket=tickets[i];
      if(ticket?.status==='ok')accepted++;
      else{
        rejected++;
        if(ticket?.details?.error==='DeviceNotRegistered'){
          await query('DELETE FROM user_push_tokens WHERE token=$1 AND user_id=$2',[tokenBatch[i],userId])
            .catch(()=>{});
        }else if(ticket?.status==='error'){
          console.warn('Expo push ticket error:',String(ticket.details?.error||ticket.message||'unknown').slice(0,90));
        }
      }
    }
  }
  return {registered_devices:tokens.length,accepted,rejected};
}

export async function sendTaskPush({userId,taskId,title}){
  return sendToUser(userId,{type:'TASK_ASSIGNED',taskId,taskTitle:title});
}
export async function sendSelfTestPush(userId){
  return sendToUser(userId,{type:'TEST_PUSH'});
}
