import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();
const app = express();

app.use(cors());
app.use(express.json({ limit: '3mb' }));

// MongoDB Connection
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log('✅ MongoDB Connected'))
  .catch((err) => console.error('❌ MongoDB Connection Error:', err.message));

// Workspace Schema (1 License Key = 1 Client ka poora data)
const WorkspaceSchema = new mongoose.Schema(
  {
    licenseKey: { type: String, required: true, unique: true, uppercase: true, trim: true },
    clientPhone: { type: String, trim: true, index: true },
    clientTag: { type: String, trim: true },
    profile: { type: Object, default: {} },
    savedDocs: { type: Array, default: [] }
  },
  { timestamps: true }
);

const Workspace = mongoose.model('Workspace', WorkspaceSchema);

const normalizePhone = (phone) => (phone || '').replace(/\D/g, '').slice(-10);

app.get('/',(req,res)=>{
    res.send('Hi backend is running')
})

// 1. CRON JOB PING ROUTE (Render ko jagaye rakhne ke liye)
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', time: new Date().toISOString() });
});

// 2. ADMIN: Generate key hone par client ka phone & key DB mein save karein
app.post('/api/admin/register-client', async (req, res) => {
  try {
    const { adminSecret, licenseKey, clientPhone, clientTag } = req.body;
    if (adminSecret !== process.env.ADMIN_SECRET) {
      return res.status(401).json({ error: 'Incorrect Admin Secret' });
    }

    const cleanPhone = normalizePhone(clientPhone);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Valid 10-digit WhatsApp number required' });
    }

    const cleanKey = licenseKey.trim().toUpperCase();
    const client = await Workspace.findOneAndUpdate(
      { licenseKey: cleanKey },
      { $set: { licenseKey: cleanKey, clientPhone: cleanPhone, clientTag } },
      { upsert: true, new: true }
    );

    res.json({ success: true, client });
  } catch (err) {
    res.status(500).json({ error: 'Failed to register client in DB' });
  }
});

// 3. ADMIN: Saare registered clients ki list dekhne ke liye
app.post('/api/admin/clients', async (req, res) => {
  try {
    const { adminSecret } = req.body;
    if (adminSecret !== process.env.ADMIN_SECRET) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const clients = await Workspace.find({}, 'licenseKey clientPhone clientTag updatedAt savedDocs')
      .sort({ updatedAt: -1 });
    res.json({ success: true, clients });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load clients' });
  }
});

// 4. FORGOT KEY: Registered WhatsApp number se key & data recover karein
app.post('/api/recover-key', async (req, res) => {
  try {
    const cleanPhone = normalizePhone(req.body.phone);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
    }

    const workspace = await Workspace.findOne({ clientPhone: cleanPhone });
    if (!workspace) {
      return res.status(404).json({ error: 'Is number par koi Pro license registered nahi hai.' });
    }

    res.json({
      success: true,
      licenseKey: workspace.licenseKey,
      profile: workspace.profile,
      savedDocs: workspace.savedDocs
    });
  } catch (err) {
    res.status(500).json({ error: 'Recovery server error' });
  }
});

// 5. GET WORKSPACE: Pro user ka cloud data pull karein
app.get('/api/workspace/:licenseKey', async (req, res) => {
  try {
    const cleanKey = req.params.licenseKey.trim().toUpperCase();
    const workspace = await Workspace.findOne({ licenseKey: cleanKey });
    if (!workspace) return res.json({ exists: false });

    res.json({
      exists: true,
      profile: workspace.profile,
      savedDocs: workspace.savedDocs
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch cloud data' });
  }
});

// 6. SYNC WORKSPACE: Profile & Quotations background mein save karein
app.post('/api/workspace/sync', async (req, res) => {
  try {
    const { licenseKey, profile, savedDocs } = req.body;
    if (!licenseKey) return res.status(400).json({ error: 'License key missing' });

    const cleanKey = licenseKey.trim().toUpperCase();
    await Workspace.findOneAndUpdate(
      { licenseKey: cleanKey },
      { $set: { profile, savedDocs } },
      { upsert: true }
    );

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Cloud sync failed' });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));