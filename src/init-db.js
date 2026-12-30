import {readFile} from 'node:fs/promises';
import {pool} from './db.js';
try {
  for (const filename of ['001_init.sql', '002_project_teams.sql', '003_offsite_attendance.sql', '004_people_masters.sql', '005_report_downloads.sql', '007_task_notifications.sql']) {
    const sql = await readFile(new URL(`../database/${filename}`, import.meta.url), 'utf8');
    await pool.query(sql);
    console.log(`Applied ${filename}`);
  }
  console.log('Site Visit schema initialized / updated without deleting existing data.');
} catch(e) {console.error(e.message);process.exitCode=1;}
finally {await pool.end();}
