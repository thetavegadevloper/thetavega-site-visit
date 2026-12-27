import jwt from 'jsonwebtoken';
const SECRET=process.env.JWT_SECRET;
if(!SECRET || SECRET.length<32 || /REPLACE_WITH/i.test(SECRET))throw new Error('Set a strong JWT_SECRET (32+ characters) in .env');
export const issueToken=(user)=>jwt.sign({sub:user.id,role:user.role},SECRET,{expiresIn:'12h',issuer:'thetavega-site-visit'});
export function auth(req,res,next){
 const token=/^Bearer (.+)$/i.exec(req.headers.authorization||'')?.[1];
 if(!token)return res.status(401).json({error:'Login required'});
 try{req.jwt=jwt.verify(token,SECRET,{issuer:'thetavega-site-visit'});next();}
 catch{return res.status(401).json({error:'Session expired, please login'});}
}
export function management(req,res,next){if(!['MANAGER','ADMIN','HR','SUPERADMIN'].includes(req.user.role))return res.status(403).json({error:'Management role required'});next();}
export function permissions(...roles){return(req,res,next)=>roles.includes(req.user.role)?next():res.status(403).json({error:'Insufficient permissions'});}
