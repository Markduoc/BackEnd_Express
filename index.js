require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const oracledb = require('oracledb');
const path = require('path');

const app = express();
const port = process.env.PORT || 3001;

//middlewares
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
const allowedOrigins = frontendOrigin.split(',').map(origin => origin.trim());

console.log('🔗 Orígenes CORS permitidos:', allowedOrigins);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or curl) or from whitelisted origins.
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
    return callback(new Error('CORS origin not allowed'));
    }
  },
  credentials: true
}));
app.use(express.json());

// Configuración de Oracle Client
const walletPath = process.env.WALLET_LOCATION || path.join(__dirname, 'config', 'wallet_foodexpress');
console.log('🔧 Configurando wallet en:', walletPath);

try {
  const fs = require('fs');
  if (!fs.existsSync(walletPath)) {
    throw new Error(`La carpeta de wallet no existe: ${walletPath}`);
  }
  
  console.log('Archivos en wallet:', fs.readdirSync(walletPath));
  
  oracledb.initOracleClient({
    configDir: walletPath,
  });
  
  console.log('✅ Cliente Oracle inicializado correctamente');
} catch (err) {
  console.error('❌ Error inicializando el cliente de Oracle:', err.message);
  process.exit(1);
}

// Configuración de conexión a la BD
const dbConfig = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectString: process.env.DB_CONNECT_STRING,
};

console.log('📊 Configuración DB:', {
  user: dbConfig.user,
  connectString: dbConfig.connectString,
  password: '****'
});

// Función auxiliar para ejecutar consultas
async function runQuery(sql, params = [], options = {}) {
  let connection;
  try {
    connection = await oracledb.getConnection(dbConfig);
    const result = await connection.execute(sql, params, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      ...options
    });
    return result.rows;
  } catch (err) {
    console.error('❌ Error en la consulta:', err.message);
    throw err;
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
}

// ============================================
// RUTAS DE LA API
// ============================================

// ============================================
// RUTAS DE RESTAURANTES
// ============================================

// Obtener todos los restaurantes
app.get('/api/restaurantes', async (req, res) => {
  try {
    console.log('📥 Obteniendo todos los restaurantes...');
    const restaurantes = await runQuery('SELECT * FROM RESTAURANTE ORDER BY ID');
    console.log(`✅ ${restaurantes.length} restaurantes encontrados`);
    res.json(restaurantes);
  } catch (err) {
    console.error('❌ Error al obtener restaurantes:', err);
    res.status(500).json({ 
      error: 'Error al obtener restaurantes',
      message: err.message 
    });
  }
});

// Obtener un restaurante por ID
app.get('/api/restaurantes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📥 Obteniendo restaurante ID: ${id}`);
    
    const restaurantes = await runQuery(
      'SELECT * FROM RESTAURANTE WHERE ID = :id',
      { id }
    );
    
    if (restaurantes.length === 0) {
      return res.status(404).json({ error: 'Restaurante no encontrado' });
    }
    
    console.log(`✅ Restaurante encontrado:`, restaurantes[0].NOMBRE);
    res.json(restaurantes[0]);
  } catch (err) {
    console.error('❌ Error al obtener restaurante:', err);
    res.status(500).json({ 
      error: 'Error al obtener restaurante',
      message: err.message 
    });
  }
});

// Crear un nuevo restaurante
app.post('/api/restaurantes', async (req, res) => {
  let connection;
  try {
    const { nombre, direccion, imagen_url } = req.body;
    if (!nombre || !direccion) {
      return res.status(400).json({ error: 'Nombre y dirección son requeridos' });
    }

    connection = await oracledb.getConnection(dbConfig);

    // Insertar usando la sequence y devolver el ID
    const result = await connection.execute(
      `INSERT INTO RESTAURANTE (ID, NOMBRE, DIRECCION, IMAGEN_URL)
       VALUES (restaurante_seq.NEXTVAL, :nombre, :direccion, :imagen_url)
       RETURNING ID INTO :id`,
      {
        nombre,
        direccion,
        imagen_url: imagen_url || null,
        id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
      },
      { autoCommit: true }
    );

    const newId = result.outBinds.id[0];
    console.log(`✅ Restaurante creado con ID: ${newId}`);

    // Recuperar el restaurante creado
    const restaurantes = await runQuery('SELECT * FROM RESTAURANTE WHERE ID = :id', { id: newId });
    res.status(201).json(restaurantes[0]);
  } catch (err) {
    console.error('❌ Error al crear restaurante:', err);
    res.status(500).json({ error: 'Error al crear restaurante', message: err.message });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
});

// Crear un nuevo usuario (usuario o restaurante propietario)
app.post('/api/usuarios', async (req, res) => {
  let connection;
  try {
    const { nombre, correo, password, account_type = 'usuario', restaurante_id = null } = req.body;
    if (!nombre || !correo || !password) {
      return res.status(400).json({ error: 'Nombre, correo y contraseña son requeridos' });
    }

    // hashear contraseña
    const hashed = await bcrypt.hash(password, 10);

    connection = await oracledb.getConnection(dbConfig);

    const result = await connection.execute(
      `INSERT INTO USUARIOS (ID, NOMBRE, CORREO, PASSWORD, ACCOUNT_TYPE, RESTAURANTE_ID)
       VALUES (usuarios_seq.NEXTVAL, :nombre, :correo, :password, :account_type, :restaurante_id)
       RETURNING ID INTO :id`,
      {
        nombre,
        correo,
        password: hashed,
        account_type,
        restaurante_id,
        id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
      },
      { autoCommit: true }
    );

    const newId = result.outBinds.id[0];
    const usuarios = await runQuery('SELECT ID, NOMBRE, CORREO, ACCOUNT_TYPE, RESTAURANTE_ID FROM USUARIOS WHERE ID = :id', { id: newId });
    res.status(201).json(usuarios[0]);
  } catch (err) {
    console.error('❌ Error al crear usuario:', err);
    // posible violación de constraint (correo duplicado)
    res.status(500).json({ error: 'Error al crear usuario', message: err.message });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
});

// Login (email + password)
app.post('/api/login', async (req, res) => {
  try {
    const { correo, password } = req.body;
    if (!correo || !password) return res.status(400).json({ error: 'Correo y contraseña son requeridos' });

    const usuarios = await runQuery('SELECT * FROM USUARIOS WHERE CORREO = :correo', { correo });
    if (usuarios.length === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const user = usuarios[0];
    const match = await bcrypt.compare(password, user.PASSWORD);
    if (!match) return res.status(401).json({ error: 'Credenciales inválidas' });

    // Crear JWT para enviarlo al cliente
    const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
    const token = jwt.sign({ id: user.ID }, JWT_SECRET, { expiresIn: '7d' });

    // Devolver usuario (sin contraseña) y el token
    const safeUser = {
      ID: user.ID,
      NOMBRE: user.NOMBRE,
      CORREO: user.CORREO,
      ACCOUNT_TYPE: user.ACCOUNT_TYPE,
      RESTAURANTE_ID: user.RESTAURANTE_ID
    };
    res.json({ usuario: safeUser, token });
  } catch (err) {
    console.error('❌ Error en login:', err);
    res.status(500).json({ error: 'Error en login', message: err.message });
  }
});

// Middleware para verificar el token en las rutas protegidas
const verificarToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado: No hay token' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.id;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'No autorizado: Token inválido' });
  }
};

// Obtener el usuario actual a partir del token
app.get('/api/me', verificarToken, async (req, res) => {
  try {
    const usuarios = await runQuery('SELECT ID, NOMBRE, CORREO, ACCOUNT_TYPE, RESTAURANTE_ID FROM USUARIOS WHERE ID = :id', { id: req.userId });
    if (!usuarios || usuarios.length === 0) return res.status(401).json({ error: 'Usuario no encontrado' });
    res.json(usuarios[0]);
  } catch (err) {
    console.error('❌ Error en /api/me:', err);
    res.status(500).json({ error: 'Error interno', message: err.message });
  }
});

// Logout - clear cookie
app.post('/api/logout', (req, res) => {
  res.json({ success: true });
});

// Ruta raíz
app.get('/', (req, res) => {
  res.json({
    message: 'FoodExpress API',
    version: '1.0.0',
    endpoints: {
      productos: {
        listar: 'GET /api/productos',
        obtener: 'GET /api/productos/:id',
        crear: 'POST /api/productos',
        actualizar: 'PUT /api/productos/:id',
        eliminar: 'DELETE /api/productos/:id'
      },
      categorias: 'GET /api/categorias'
    }
  });
});

// Obtener todos los productos
app.get('/api/productos', async (req, res) => {
  try {
    console.log('📥 Obteniendo todos los productos...');
    // permitir filtrar por restaurante_id vía query string
    const { restaurante_id } = req.query;
    let sql = `
      SELECT p.*, r.NOMBRE AS RESTAURANT_NOMBRE 
      FROM PRODUCTOS p 
      JOIN RESTAURANTE r ON p.RESTAURANTE_ID = r.ID 
    `;
    const params = {};
    if (restaurante_id) {
      sql += ` WHERE p.RESTAURANTE_ID = :restaurante_id `;
      params.restaurante_id = restaurante_id;
    }
    sql += ` ORDER BY p.ID`;

    const productos = await runQuery(sql, params);
    console.log(`✅ ${productos.length} productos encontrados`);
    res.json(productos);
  } catch (err) {
    console.error('❌ Error al obtener productos:', err);
    res.status(500).json({ 
      error: 'Error al obtener productos',
      message: err.message 
    });
  }
});


// Obtener productos de un restaurante específico
app.get('/api/restaurantes/:id/productos', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📥 Obteniendo productos del restaurante ID: ${id}`);
    const productos = await runQuery(
      `SELECT p.*, r.NOMBRE AS RESTAURANT_NOMBRE
       FROM PRODUCTOS p
       JOIN RESTAURANTE r ON p.RESTAURANTE_ID = r.ID
       WHERE p.RESTAURANTE_ID = :id
       ORDER BY p.ID`,
      { id }
    );
    console.log(`✅ ${productos.length} productos encontrados para restaurante ${id}`);
    res.json(productos);
  } catch (err) {
    console.error('❌ Error al obtener productos del restaurante:', err);
    res.status(500).json({ error: 'Error al obtener productos', message: err.message });
  }
});

// Obtener un producto por ID
app.get('/api/productos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📥 Obteniendo producto ID: ${id}`);
    
    const productos = await runQuery(
      `SELECT p.*, r.NOMBRE AS RESTAURANT_NOMBRE 
       FROM PRODUCTOS p 
       JOIN RESTAURANTE r ON p.RESTAURANTE_ID = r.ID 
       WHERE p.ID = :id
      `,
      { id }
    );
    
    if (productos.length === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    
    console.log(`✅ Producto encontrado:`, productos[0].NOMBRE);
    res.json(productos[0]);
  } catch (err) {
    console.error('❌ Error al obtener producto:', err);
    res.status(500).json({ 
      error: 'Error al obtener producto',
      message: err.message 
    });
  }
});

// Obtener productos por categoría
app.get('/api/productos/categoria/:categoria', async (req, res) => {
  try {
    const { categoria } = req.params;
    console.log(`📥 Obteniendo productos de categoría: ${categoria}`);
    
    const productos = await runQuery(
      `SELECT p.*, r.NOMBRE AS RESTAURANT_NOMBRE 
       FROM PRODUCTOS p 
       JOIN RESTAURANTE r ON p.RESTAURANTE_ID = r.ID 
       WHERE UPPER(p.CATEGORIA) = UPPER(:categoria) 
       ORDER BY p.ID
      `,
      { categoria }
    );
    
    console.log(`✅ ${productos.length} productos encontrados en categoría ${categoria}`);
    res.json(productos);
  } catch (err) {
    console.error('❌ Error al obtener productos por categoría:', err);
    res.status(500).json({ 
      error: 'Error al obtener productos',
      message: err.message 
    });
  }
});

// Obtener todas las categorías únicas
app.get('/api/categorias', async (req, res) => {
  try {
    console.log('📥 Obteniendo categorías...');
    const categorias = await runQuery(
      'SELECT DISTINCT CATEGORIA FROM PRODUCTOS WHERE CATEGORIA IS NOT NULL ORDER BY CATEGORIA'
    );
    console.log(`✅ ${categorias.length} categorías encontradas`);
    res.json(categorias.map(c => c.CATEGORIA));
  } catch (err) {
    console.error('❌ Error al obtener categorías:', err);
    res.status(500).json({ 
      error: 'Error al obtener categorías',
      message: err.message 
    });
  }
});

// Crear un nuevo producto
app.post('/api/productos', async (req, res) => {
  let connection;
  try {
    const { nombre, categoria, precio, imagen_url, restaurante_id } = req.body;
    
    // Validaciones
    if (!nombre || !precio) {
      return res.status(400).json({ 
        error: 'Nombre y precio son requeridos' 
      });
    }
    
    console.log('📝 Creando nuevo producto:', nombre);
    
    connection = await oracledb.getConnection(dbConfig);
    
    // Obtener el siguiente ID
    const idResult = await connection.execute(
      'SELECT NVL(MAX(ID), 0) + 1 AS NEXT_ID FROM PRODUCTOS'
    );
    const nextId = idResult.rows[0][0];
    
    // Insertar el producto, incluyendo restaurante_id si se provee
    await connection.execute(
      `INSERT INTO PRODUCTOS (ID, NOMBRE, CATEGORIA, PRECIO, IMAGEN_URL, RESTAURANTE_ID) 
       VALUES (:id, :nombre, :categoria, :precio, :imagen_url, :restaurante_id)`,
      {
        id: nextId,
        nombre,
        categoria: categoria || null,
        precio,
        imagen_url: imagen_url || null,
        restaurante_id: restaurante_id || null
      },
      { autoCommit: true }
    );
    
    console.log(`✅ Producto creado con ID: ${nextId}`);
    res.status(201).json({ 
      message: 'Producto creado exitosamente',
      id: nextId 
    });
  } catch (err) {
    console.error('❌ Error al crear producto:', err);
    res.status(500).json({ 
      error: 'Error al crear producto',
      message: err.message 
    });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
});

// Actualizar un producto
app.put('/api/productos/:id', async (req, res) => {
  let connection;
  try {
    const { id } = req.params;
    const { nombre, categoria, precio, imagen_url, restaurante_id } = req.body;
    
    console.log(`📝 Actualizando producto ID: ${id}`);
    
    connection = await oracledb.getConnection(dbConfig);
    
    const result = await connection.execute(
      `UPDATE PRODUCTOS 
       SET NOMBRE = :nombre,
           CATEGORIA = :categoria,
           PRECIO = :precio,
           IMAGEN_URL = :imagen_url,
           RESTAURANTE_ID = :restaurante_id
       WHERE ID = :id`,
      {
        id,
        nombre,
        categoria: categoria || null,
        precio,
        imagen_url: imagen_url || null,
        restaurante_id: restaurante_id || null
      },
      { autoCommit: true }
    );
    
    if (result.rowsAffected === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    
    console.log(`✅ Producto ${id} actualizado`);
    res.json({ message: 'Producto actualizado exitosamente' });
  } catch (err) {
    console.error('❌ Error al actualizar producto:', err);
    res.status(500).json({ 
      error: 'Error al actualizar producto',
      message: err.message 
    });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
});

// Eliminar un producto
app.delete('/api/productos/:id', async (req, res) => {
  let connection;
  try {
    const { id } = req.params;
    
    console.log(`🗑️ Eliminando producto ID: ${id}`);
    
    connection = await oracledb.getConnection(dbConfig);
    
    const result = await connection.execute(
      'DELETE FROM PRODUCTOS WHERE ID = :id',
      { id },
      { autoCommit: true }
    );
    
    if (result.rowsAffected === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    
    console.log(`✅ Producto ${id} eliminado`);
    res.json({ message: 'Producto eliminado exitosamente' });
  } catch (err) {
    console.error('❌ Error al eliminar producto:', err);
    res.status(500).json({ 
      error: 'Error al eliminar producto',
      message: err.message 
    });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error cerrando conexión:', err);
      }
    }
  }
});

// Ruta 404
app.use((req, res) => {
  res.status(404).json({ 
    error: 'Ruta no encontrada',
    path: req.path 
  });
});

// Manejo de errores global
app.use((err, req, res, next) => {
  console.error('❌ Error no manejado:', err);
  res.status(500).json({ 
    error: 'Error interno del servidor',
    message: err.message 
  });
});

// Iniciar servidor
app.listen(port, () => {
  console.log('');
  console.log('═══════════════════════════════════════════════');
  console.log('🚀 Servidor FoodExpress corriendo');
  console.log(`📡 Puerto: ${port}`);
  console.log(`🌐 URL: http://localhost:${port}`);
  console.log('═══════════════════════════════════════════════');
  console.log('');
});

// Manejo de cierre graceful
process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando servidor...');
  process.exit(0);
});