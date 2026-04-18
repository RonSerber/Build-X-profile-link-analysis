require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/crawl', require('./src/routes/crawl'));
app.use('/api/graph', require('./src/routes/graph'));

app.get('/api/status', (req, res) => res.json({ status: 'ok' }));

// DELETE /api/session — wipe saved cookies to force a fresh login
app.delete('/api/session', (req, res) => {
  const cookiePath = path.join(__dirname, 'session-cookies.json');
  const fs = require('fs');
  if (fs.existsSync(cookiePath)) {
    fs.unlinkSync(cookiePath);
    res.json({ message: 'Session cleared. Restart the server to re-login.' });
  } else {
    res.json({ message: 'No session file found.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`X Graph Intelligence running at http://localhost:${PORT}`);
});
