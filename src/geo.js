export function distanceM(lat1,lon1,lat2,lon2){
 const R=6371000,rad=x=>x*Math.PI/180;
 const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lon2-lon1)/2)**2;
 return 2*R*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
export function coords(body={}){
 if(body.latitude===null||body.latitude===undefined||body.longitude===null||body.longitude===undefined||body.accuracy_m===null||body.accuracy_m===undefined)return null;
 const lat=Number(body.latitude),lon=Number(body.longitude),accuracy=Number(body.accuracy_m);
 return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&Number.isFinite(accuracy)&&accuracy>0&&accuracy<=200?{lat,lon,accuracy}:null;
}
