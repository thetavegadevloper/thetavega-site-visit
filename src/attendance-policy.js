import {distanceM} from './geo.js';
/** Derive check-in classification without trusting a client-supplied inside/outside flag. */
export function classifyAttendance(site, g) {
 const meters=site?distanceM(g.lat,g.lon,site.latitude,site.longitude):null;
 const locationType=!site?'REMOTE':meters>site.radius_m?'OFF_SITE':'ON_SITE';
 return {meters,locationType,reviewStatus:locationType==='ON_SITE'?'NOT_REQUIRED':'PENDING'};
}
