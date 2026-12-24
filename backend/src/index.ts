import express from 'express';

const app = express();
const port = Number(process.env.PORT ?? 3000);

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'pflegerp-backend' });
});

app.listen(port, () => {
  console.log(`PflegERP Backend lauscht auf Port ${port}`);
});
