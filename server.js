// Punto de entrada: `npm start`
process.removeAllListeners('warning'); // oculta el aviso "SQLite is experimental" de Node 22
const app = require('./src/app');
const { bootstrap, DB_PATH } = require('./src/db');

const PORT = Number(process.env.PORT) || 3000;
const admin = bootstrap();
app.listen(PORT, () => {
  console.log(`Corriendo en http://localhost:${PORT}  (base: ${DB_PATH})`);
  if (admin) {
    console.log('\n=== PRIMER ARRANQUE: usuario coach creado ===');
    console.log(`  usuario:    ${admin.username}`);
    console.log(`  contraseña: ${admin.password}`);
    console.log('  Cambiala desde "Mi perfil" después de entrar.\n');
  }
});
