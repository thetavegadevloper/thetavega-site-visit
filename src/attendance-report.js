// Company-wide attendance reports, with time converted to Asia/Kolkata for display.

export function reportRange(from,to,employeeId=null){
  const iso=/^\d{4}-\d{2}-\d{2}$/;
  const validDate=(v)=>iso.test(String(v||''))&&!Number.isNaN(Date.parse(v))&&new Date(`${v}T00:00:00.000Z`).toISOString().slice(0,10)===v;
  if(!validDate(from)||!validDate(to)||from>to)throw Object.assign(new Error('Enter valid From and To dates (YYYY-MM-DD)'),{status:400});
  const diff=(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000;
  if(diff>366)throw Object.assign(new Error('Select a report range of 367 days or less'),{status:400});
  if(employeeId && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(employeeId))throw Object.assign(new Error('Invalid employee filter'),{status:400});
  return {from,to,employeeId:employeeId||null};
}

export async function attendanceRows(query,{from,to,employeeId=null}){
  const sql=`SELECT u.id employee_id, u.full_name employee_name, u.employee_code,
      u.department, u.designation, u.role, u.status employee_status,
      a.id attendance_id, a.work_date::text work_date, a.check_in_at, a.check_out_at,
      CASE WHEN a.id IS NULL THEN ''
           WHEN a.location_type='ON_SITE' AND s.id IS NOT NULL THEN s.name
           ELSE COALESCE(NULLIF(a.location_note,''),s.name,'Remote / Anywhere') END site_or_reason,
      COALESCE(a.location_note,'') reason, COALESCE(a.location_type,'') location_type,
      COALESCE(a.review_status,'') review_status,
      COALESCE(TO_CHAR(a.check_in_at AT TIME ZONE 'Asia/Kolkata','HH12:MI AM'),'') in_time,
      COALESCE(TO_CHAR(a.check_out_at AT TIME ZONE 'Asia/Kolkata','HH12:MI AM'),'') out_time,
      a.check_in_accuracy_m
    FROM users u
    LEFT JOIN attendance a ON a.employee_id=u.id AND a.work_date BETWEEN $1::date AND $2::date
    LEFT JOIN sites s ON s.id=a.site_id
    WHERE ($3::uuid IS NULL OR u.id=$3)
    ORDER BY LOWER(u.full_name),u.employee_code,a.work_date DESC,a.check_in_at DESC
    LIMIT 10001`;
  const {rows}=await query(sql,[from,to,employeeId]);
  if(rows.length>10000)throw Object.assign(new Error('Report has more than 10,000 lines. Choose a smaller date range.'),{status:413});
  return rows;
}

const safe=(v)=>{const s=String(v??'');return /^[\s]*[=+@\-\t\r]/.test(s)?`'${s}`:s;};
export async function attendanceWorkbook(rows,{from,to}){
  const {default:ExcelJS}=await import('exceljs');
  const wb=new ExcelJS.Workbook();wb.creator='THETAVEGA TECH PVT. LTD.';wb.created=new Date();
  const sheet=wb.addWorksheet('Attendance',{views:[{state:'frozen',ySplit:5}],properties:{defaultRowHeight:20}});
  sheet.mergeCells('A1:K1');sheet.getCell('A1').value='THETAVEGA TECH PVT. LTD.  |  SITE VISIT ATTENDANCE';
  sheet.getCell('A1').font={name:'Calibri',size:17,bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getCell('A1').fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF273247'}};
  sheet.getCell('A1').alignment={vertical:'middle'};sheet.getRow(1).height=36;
  sheet.mergeCells('A2:K2');sheet.getCell('A2').value=`Report period: ${from} to ${to}   |   Time zone: IST (Asia/Kolkata)   |   Includes employees with no attendance`;
  sheet.getCell('A2').font={italic:true,color:{argb:'FF535C6B'},size:11};sheet.getRow(2).height=26;
  sheet.mergeCells('A3:K3');sheet.getCell('A3').value=`Employees: ${new Set(rows.map(x=>x.employee_id)).size}    |    Attendance records: ${rows.filter(x=>x.attendance_id).length}`;
  sheet.getCell('A3').font={bold:true,color:{argb:'FFDD632B'}};
  const headers=['Employee Name','Employee Code','Department','Designation','Site / Remote Reason','Date','In Time (IST)','Out Time (IST)','Location Type','Review Status','Employee Status'];
  sheet.getRow(5).values=headers; sheet.getRow(5).height=27;
  sheet.getRow(5).eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF68B2C'}};cell.font={bold:true,color:{argb:'FFFFFFFF'}};cell.alignment={vertical:'middle'};});
  for(const [i,r] of rows.entries()){
    const row=sheet.addRow([safe(r.employee_name),safe(r.employee_code),safe(r.department),safe(r.designation),safe(r.site_or_reason),r.work_date||'',r.in_time||'',r.out_time||'',safe(r.location_type),safe(r.review_status),safe(r.employee_status)]);
    row.height=21;
    if(i%2===1)row.eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFF8F3'}};});
    if(!r.attendance_id)row.getCell(5).value='No attendance recorded';
  }
  const widths=[26,18,20,20,42,17,17,17,18,18,20];
  widths.forEach((w,i)=>sheet.getColumn(i+1).width=w);
  sheet.autoFilter={from:{row:5,column:1},to:{row:Math.max(6,rows.length+5),column:11}};
  sheet.getColumn(6).alignment={horizontal:'center'};sheet.getColumn(7).alignment={horizontal:'center'};sheet.getColumn(8).alignment={horizontal:'center'};
  return wb.xlsx.writeBuffer();
}
