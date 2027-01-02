require('dotenv').config();
const playlistRoutes = require("./routes/playlists");
const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const sleepStageRoutes = require("./routes/sleepStage");

const {configuredServiceClient,rejectPrivilegedWebSecrets}=require('./services/serviceConfiguration');
rejectPrivilegedWebSecrets(process.env);
const invitationIssuer=configuredServiceClient(process.env,'INVITATION_ISSUER');
const identityWorker=configuredServiceClient(process.env,'IDENTITY_WORKER');
const app = express();
require('./services/proxyTrust').configureProxyTrust(app, process.env.TRUST_PROXY_IP);
const PORT = process.env.PORT || 5001;
const HOST = process.env.HOST || '127.0.0.1';
const assignmentRoutes = require("./routes/assignments");
const { securityMiddleware } = require('./services/securityMiddleware');
const { createEnrollmentRouter } = require('./routes/enrollment');
const { createStudyPlanRouter } = require('./routes/studyPlan');
const { createSleepResearchRouter } = require('./routes/sleepResearch');
const security = securityMiddleware(db);
const userRoutes = require("./routes/users");
const adminRoutes = require("./routes/admin");

// Middleware
app.use(cors());
app.use(express.json());
app.use('/study-audio', express.static(
  path.resolve(__dirname, '../frontend/public/audio'),
  { dotfiles: 'deny', fallthrough: false, index: false }
));
app.use("/api/sleep-stage", security.authenticate, security.admin, sleepStageRoutes);

const toLecture = row => ({
  id: row.id,
  title: row.title,
  description: row.description,
  instructor: row.instructor,
  duration: row.duration,
  category: row.category,
  thumbnail: row.thumbnail,
  videoUrl: row.video_url,
});

// Routes
app.get('/', (req, res) => {
  res.json({ message: 'Educational Lecture Platform API' });
});

// Get all lectures
app.get('/api/lectures', async (req, res) => {
  try {
    const { category } = req.query;

    const result = category && category !== 'all'
      ? await db.query('SELECT * FROM lectures WHERE category ILIKE $1 ORDER BY id', [category])
      : await db.query('SELECT * FROM lectures ORDER BY id');

    res.json(result.rows.map(toLecture));
  } catch (error) {
    console.error('Error fetching lectures:', error);
    res.status(500).json({ message: 'Failed to fetch lectures' });
  }
});

// Get lecture by ID
app.get('/api/lectures/:id', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM lectures WHERE id = $1', [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Lecture not found' });
    }

    res.json(toLecture(result.rows[0]));
  } catch (error) {
    console.error('Error fetching lecture:', error);
    res.status(500).json({ message: 'Failed to fetch lecture' });
  }
});

// A lecture's quiz: its link and questions. Correct answers are never sent;
// grading happens in POST /api/users/:id/quiz-attempts.
app.get('/api/lectures/:id/quiz', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM quizzes WHERE lecture_id = $1', [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'No quiz for this lecture' });
    }

    const quiz = result.rows[0];
    const questions = await db.query(
      `SELECT
         qq.id,
         qq.prompt,
         json_agg(json_build_object('id', o.id, 'text', o.option_text) ORDER BY o.position) AS options
       FROM quiz_questions qq
       JOIN quiz_question_options o ON o.question_id = qq.id
       WHERE qq.quiz_id = $1
       GROUP BY qq.id
       ORDER BY qq.position`,
      [quiz.id]
    );

    res.json({ id: quiz.id, lectureId: quiz.lecture_id, link: quiz.link, questions: questions.rows });
  } catch (error) {
    console.error('Error fetching quiz:', error);
    res.status(500).json({ message: 'Failed to fetch quiz' });
  }
});

// Get all categories
app.get('/api/categories', async (req, res) => {
  try {
    const result = await db.query('SELECT DISTINCT category FROM lectures ORDER BY category');
    res.json(result.rows.map(row => row.category));
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ message: 'Failed to fetch categories' });
  }
});

app.use("/api/playlists", playlistRoutes);
app.use("/api/assignments", security.authenticate, security.admin, assignmentRoutes);
console.log("Assignments route loaded");
// Username-only legacy login/register cannot establish identity.
app.use('/api/auth/login', (req,res) => res.status(410).json({message:'Verified enrollment required'}));
app.use('/api/auth/register', (req,res) => res.status(410).json({message:'Verified enrollment required'}));
app.use('/api/auth', createEnrollmentRouter({db,verifyPrincipal:security.verifyPrincipal,invitationIssuer}));
app.use('/api/users/:id', security.authenticate, security.owner);
app.use('/api/users', createStudyPlanRouter({db,verifyPrincipal:security.verifyPrincipal}));
// Explicitly opt in only after the isolated migration, credential and security review.
let asleepTransport = identityWorker ? {async getSession(expectedUser,sessionId,authorization){const result=await identityWorker.post('/session',{sdkSessionId:sessionId},authorization);if(result.status!==200||result.body?.sdkUserId!==expectedUser||!result.body?.report)throw Error('Verified session unavailable');return result.body.report}} : null;
require('./services/identityProvisioningGate').assertWebProvisioningDisabled(process.env);
app.use('/api/asleep-identity', require('./services/identityWorkerProxy').createIdentityWorkerProxy({verifyPrincipal:security.verifyPrincipal,worker:identityWorker,lookupBound:async id=>{const r=await db.query("SELECT i.asleep_user_id FROM participant_asleep_identities i JOIN asleep_identity_claims c ON c.participant_id=i.participant_id AND c.sdk_user_id=i.asleep_user_id AND c.state='bound' WHERE i.participant_id=$1",[id]);return r.rows.length===1?r.rows[0].asleep_user_id:null}}));

app.use('/api/research', createSleepResearchRouter({db,verifyPrincipal:security.verifyPrincipal,asleepTransport}));
app.use("/api/users", userRoutes);
app.use("/api/admin", security.authenticate, security.admin, adminRoutes);


require('./services/webDatabaseGuard').assertWebDatabaseAccess(db).then(()=>{
 app.listen(PORT, HOST, () => { console.log(`Server is running on http://${HOST}:${PORT}`); });
}).catch(()=>{console.error('Web database role verification failed');process.exitCode=1});




