const { Pool } = require('pg');

// Koneksi ke Neon PostgreSQL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

exports.handler = async (event, context) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
  };

  // Handle OPTIONS request for CORS
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers
    };
  }

  try {
    const { path, httpMethod } = event;
    const body = JSON.parse(event.body || '{}');

    // Helper function untuk response
    const response = (statusCode, data) => ({
      statusCode,
      headers,
      body: JSON.stringify(data)
    });

    // Extract path parameters
    const pathParts = path.split('/').filter(Boolean);
    const resource = pathParts[0];
    const resourceId = pathParts[1];

    // Login endpoint
    if (resource === 'login' && httpMethod === 'POST') {
      const { username, password } = body;
      
      // Cek admin
      const adminResult = await pool.query(
        'SELECT * FROM admins WHERE username = $1 AND password = $2',
        [username, password]
      );
      
      if (adminResult.rows.length > 0) {
        return response(200, { role: 'admin', ...adminResult.rows[0] });
      }
      
      // Cek voter
      const voterResult = await pool.query(
        'SELECT * FROM voters WHERE nis = $1 AND password = $2',
        [username, password]
      );
      
      if (voterResult.rows.length > 0) {
        return response(200, { role: 'voter', ...voterResult.rows[0] });
      }
      
      return response(401, { error: 'Username atau password salah' });
    }

    // Get candidates
    if (resource === 'candidates' && httpMethod === 'GET') {
      const result = await pool.query('SELECT * FROM candidates ORDER BY number');
      return response(200, result.rows);
    }

    // Add candidate
    if (resource === 'candidates' && httpMethod === 'POST') {
      const { number, ketua_name, ketua_class, wakil_name, wakil_class, vision, mission } = body;
      
      // Cek nomor urut sudah ada
      const existing = await pool.query('SELECT id FROM candidates WHERE number = $1', [number]);
      if (existing.rows.length > 0) {
        return response(400, { error: 'Nomor urut sudah digunakan' });
      }
      
      const result = await pool.query(
        `INSERT INTO candidates (number, ketua_name, ketua_class, wakil_name, wakil_class, vision, mission) 
         VALUES ($1, $2, $3, $4, $5, $6) 
         RETURNING *`,
        [number, ketua_name, ketua_class, wakil_name, wakil_class, vision, mission]
      );
      
      return response(201, result.rows[0]);
    }

    // Delete candidate
    if (resource === 'candidates' && resourceId && httpMethod === 'DELETE') {
      // Hapus candidate
      await pool.query('DELETE FROM candidates WHERE id = $1', [resourceId]);
      
      // Hapus votes yang terkait
      await pool.query('DELETE FROM votes WHERE candidate_id = $1', [resourceId]);
      
      return response(200, { message: 'Kandidat berhasil dihapus' });
    }

    // Get voters
    if (resource === 'voters' && httpMethod === 'GET') {
      const result = await pool.query('SELECT * FROM voters ORDER BY name');
      return response(200, result.rows);
    }

    // Add voter
    if (resource === 'voters' && httpMethod === 'POST') {
      const { nis, name, class: voterClass, password } = body;
      
      // Cek NIS sudah ada
      const existing = await pool.query('SELECT id FROM voters WHERE nis = $1', [nis]);
      if (existing.rows.length > 0) {
        return response(400, { error: 'NIS sudah terdaftar' });
      }
      
      const result = await pool.query(
        `INSERT INTO voters (nis, name, class, password) 
         VALUES ($1, $2, $3, $4) 
         RETURNING *`,
        [nis, name, voterClass, password]
      );
      
      return response(201, result.rows[0]);
    }

    // Delete voter
    if (resource === 'voters' && resourceId && httpMethod === 'DELETE') {
      // Hapus voter
      await pool.query('DELETE FROM voters WHERE id = $1', [resourceId]);
      
      // Hapus votes yang terkait
      await pool.query('DELETE FROM votes WHERE voter_id = $1', [resourceId]);
      
      return response(200, { message: 'Pemilih berhasil dihapus' });
    }

    // Get admins
    if (resource === 'admins' && httpMethod === 'GET') {
      const result = await pool.query('SELECT * FROM admins ORDER BY name');
      return response(200, result.rows);
    }

    // Add admin
    if (resource === 'admins' && httpMethod === 'POST') {
      const { username, password, name, position } = body;
      
      // Cek username sudah ada
      const existing = await pool.query('SELECT id FROM admins WHERE username = $1', [username]);
      if (existing.rows.length > 0) {
        return response(400, { error: 'Username sudah digunakan' });
      }
      
      const result = await pool.query(
        `INSERT INTO admins (username, password, name, position) 
         VALUES ($1, $2, $3, $4) 
         RETURNING *`,
        [username, password, name, position]
      );
      
      return response(201, result.rows[0]);
    }

    // Delete admin
    if (resource === 'admins' && resourceId && httpMethod === 'DELETE') {
      // Cek apakah admin utama (id 1)
      if (resourceId === '1') {
        return response(403, { error: 'Admin utama tidak dapat dihapus' });
      }
      
      await pool.query('DELETE FROM admins WHERE id = $1', [resourceId]);
      return response(200, { message: 'Admin berhasil dihapus' });
    }

    // Vote
    if (resource === 'vote' && httpMethod === 'POST') {
      const { voterId, candidateId } = body;
      
      // Cek apakah sudah vote
      const existingVote = await pool.query(
        'SELECT id FROM votes WHERE voter_id = $1',
        [voterId]
      );
      
      if (existingVote.rows.length > 0) {
        return response(400, { error: 'Anda sudah melakukan voting' });
      }
      
      // Insert vote
      await pool.query(
        'INSERT INTO votes (voter_id, candidate_id) VALUES ($1, $2)',
        [voterId, candidateId]
      );
      
      // Update voter status
      await pool.query(
        'UPDATE voters SET has_voted = TRUE, voted_at = NOW() WHERE id = $1',
        [voterId]
      );
      
      // Update vote count
      await pool.query(
        'UPDATE candidates SET vote_count = vote_count + 1 WHERE id = $1',
        [candidateId]
      );
      
      return response(200, { message: 'Vote berhasil' });
    }

    // Get results
    if (resource === 'results' && httpMethod === 'GET') {
      const result = await pool.query(`
        SELECT c.*, 
               COUNT(v.id) as total_votes,
               ROUND((COUNT(v.id) * 100.0 / NULLIF((SELECT COUNT(*) FROM votes), 0)), 1) as percentage
        FROM candidates c
        LEFT JOIN votes v ON c.id = v.candidate_id
        GROUP BY c.id, c.number, c.ketua_name, c.ketua_class, c.wakil_name, c.wakil_class, c.vision, c.mission, c.vote_count
        ORDER BY total_votes DESC
      `);
      
      return response(200, result.rows);
    }

    // Reset votes
    if (resource === 'reset-votes' && httpMethod === 'POST') {
      // Hapus semua votes
      await pool.query('DELETE FROM votes');
      
      // Reset voter status
      await pool.query('UPDATE voters SET has_voted = FALSE, voted_at = NULL');
      
      // Reset vote count
      await pool.query('UPDATE candidates SET vote_count = 0');
      
      return response(200, { message: 'Semua vote berhasil direset' });
    }

    // Reset all data
    if (resource === 'reset-all' && httpMethod === 'POST') {
      // Hapus semua data kecuali admin default
      await pool.query('DELETE FROM votes');
      await pool.query('DELETE FROM voters');
      await pool.query('DELETE FROM candidates');
      await pool.query("DELETE FROM admins WHERE username != 'admin'");
      
      return response(200, { message: 'Semua data berhasil direset' });
    }

    return response(404, { error: 'Endpoint not found' });

  } catch (error) {
    console.error('Database error:', error);
    return response(500, { error: 'Internal server error' });
  }
};