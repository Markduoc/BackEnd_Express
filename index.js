require('dotenv').config();
const express = require('express');
const cors = require('cors');
const oracledb = require('oracledb');
const path = require('path');

const app = express();
const port = process.env.PORT || 3001;

// --- Configuración de la wallet oracle ---
try {
  const walletPath = path.resolve(__dirname, 'config', 'wallet_foodexpress');
  
  console.log('DEBUG: Intentando usar la wallet en ruta:', walletPath);
  
  // Verifica que la carpeta existe
  const fs = require('fs');
  if (!fs.existsSync(walletPath)) {
    throw new Error(`La carpeta de wallet no existe: ${walletPath}`);
  }
  
  // Lista los archivos en la wallet para debug
  console.log('Archivos en wallet:', fs.readdirSync(walletPath));
  
  oracledb.initOracleClient({ 
    configDir: walletPath,
    // Opcionalmente puedes especificar la librería:
    // libDir: 'C:\\instantclient_19_8' // si tienes instant client instalado
  });
  
  console.log('Cliente Oracle inicializado correctamente');
} catch (err) {
  console.error("Error inicializando el cliente de Oracle:", err.message);
  process.exit(1);
}

// Middlewares
app.use(cors());
app.use(express.json());

// --- Configuración de la conexión a la BD ---
const dbConfig = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectString: process.env.DB_CONNECT_STRING,
    walletLocation: process.env.WALLET_LOCATION,
    walletPassword: ''
};

console.log('Configuración DB:', {
    user: dbConfig.user,
    connectString: dbConfig.connectString,
    password: '****'
});

// Consultas SQL
async function runQuery(query, params = []) {
    let connection;
    try {
        console.log('Intentando conectar a la BD...');
        connection = await oracledb.getConnection(dbConfig);
        console.log('Conexión exitosa!');
        
        const result = await connection.execute(query, params, { 
            outFormat: oracledb.OUT_FORMAT_OBJECT 
        });
        return result.rows;
    } catch (err) {
        console.error("Error en la consulta a la BD:", err);
        throw err;
    } finally {
        if (connection) {
            try {
                await connection.close();
            } catch (err) {
                console.error("Error al cerrar la conexión:", err);
            }
        }
    }
}

// --- Rutas de la API ---

// Test endpoint
app.get('/api/test', (req, res) => {
    res.json({ message: 'Backend funcionando correctamente' });
});

// Endpoint para obtener todos los productos
app.get('/api/productos', async (req, res) => {
    try {
        const productos = await runQuery('SELECT * FROM ADMIN.productos');
        res.json(productos);
    } catch (err) {
        res.status(500).json({ 
            error: 'Error al consultar los productos',
            details: err.message 
        });
    }
});

// Endpoint para obtener todos los restaurantes
app.get('/api/restaurantes', async (req, res) => {
    try {
        const restaurantes = await runQuery('SELECT * FROM ADMIN.restaurantes');
        res.json(restaurantes);
    } catch (err) {
        res.status(500).json({ 
            error: 'Error al consultar los restaurantes',
            details: err.message 
        });
    }
});

// Iniciar el servidor
app.listen(port, () => {
    console.log(`Servidor backend corriendo en http://localhost:${port}`);
});