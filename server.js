// Entry point: `npm start`
process.removeAllListeners('warning'); // hides Node 22's "SQLite is experimental" warning
const app = require('./src/app');
const { bootstrap, DB_PATH } = require('./src/db');

const PORT = Number(process.env.PORT) || 3000;
const admin = bootstrap();
app.listen(PORT, () => {
  console.log(`Running on http://localhost:${PORT}  (database: ${DB_PATH})`);
  if (admin) {
    console.log('\n=== FIRST BOOT: head coach account created ===');
    console.log(`  username: ${admin.username}`);
    console.log(`  password: ${admin.password}`);
    console.log('  Change it from "Profile" after signing in.\n');
  }
});
