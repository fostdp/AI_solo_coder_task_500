const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

app.use(express.static(path.join(__dirname, '../client')));

const stallsRouter = require('./routes/stalls');
const reservationsRouter = require('./routes/reservations');
const adminRouter = require('./routes/admin');
const waitlistsRouter = require('./routes/waitlists');
const userRouter = require('./routes/user');

app.use('/api/stalls', stallsRouter);
app.use('/api/reservations', reservationsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/waitlists', waitlistsRouter);
app.use('/api/user', userRouter);

app.get('/api/health', (req, res) => {
  res.json({ success: true, message: '服务运行正常', timestamp: new Date().toISOString() });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/index.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/admin.html'));
});

app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(500).json({ success: false, message: '服务器内部错误' });
});

async function startServer() {
  const db = require('./database');
  await db.initDatabase();
  
  app.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`  社区跳蚤市场摊位预约系统`);
    console.log(`========================================`);
    console.log(`服务已启动，端口: ${PORT}`);
    console.log(`访问地址: http://localhost:${PORT}`);
    console.log(`管理员面板: http://localhost:${PORT}/admin`);
    console.log(`========================================\n`);
  });
}

startServer();
