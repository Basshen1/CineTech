import express from 'express';
import { resolve } from 'node:path';
import { all, get, run, transaction, normalize, movieList, published } from './db.js';
import { seed } from './seed.js';
import {
  token, digest, validPassword, passwordHash, matches, issueSession, session, sessionOptions,
  requireUser, requireAdmin, rateLimit
} from './auth.js';
import { enabled, moderate, ask, model, repeatedReview, AiUnavailable } from './ai.js';

seed();
const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const origin = process.env.PUBLIC_ORIGIN;
if (origin && new URL(origin).protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must be HTTPS.');

app.disable('x-powered-by');
if (origin) app.set('trust proxy', 'loopback');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  });
  if (origin) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method)) {
    const trusted = origin || 'http://' + req.get('host');
    if (req.get('Sec-Fetch-Site') === 'cross-site' || (req.get('origin') && req.get('origin') !== trusted)) {
      return res.status(403).json({ error: 'Cross-origin request denied.' });
    }
    if (!req.is('application/json')) return res.status(415).json({ error: 'Send JSON.' });
  }
  next();
}, express.json({ limit: '16kb' }), session);

const clean = value => typeof value === 'string' ? value.trim() : '';
const loginLimit = rateLimit(12, 10);
const reviewLimit = rateLimit(8, 5, req => req.user.id);
const reviewNetworkLimit = rateLimit(35, 5);
const questionLimit = rateLimit(12, 5);
const invalid = (res, error) => res.status(400).json({ error });
const missing = (res, error) => res.status(404).json({ error });
const userNameOkay = name => /^(?!demo_)[a-z0-9_]{3,24}$/i.test(name);
const findUser = name => get("SELECT * FROM users WHERE username=? AND role<>'demo'", name);
const findMovie = id => get('SELECT * FROM movies WHERE id=?', id);
const movieId = req => /^\d+$/.test(req.params.id) ? Number(req.params.id) : -1;

app.get('/api/config', (_req, res) => res.json({ ai: enabled, model: enabled ? model : null }));
app.get('/api/me', (req, res) => res.json({ user: req.user || null }));
app.post('/api/register', loginLimit, async (req, res) => {
  const username = clean(req.body?.username);
  const { password, confirm } = req.body || {};
  if (!userNameOkay(username)) return invalid(res, 'Use 3–24 letters, numbers or underscores.');
  if (!validPassword(password) || password !== confirm) return invalid(res, 'Use 12–128 characters and matching passwords.');
  const recovery = token();
  const hash = await passwordHash(password);
  const result = run('INSERT INTO users(username,password,recovery) VALUES (?,?,?) ON CONFLICT DO NOTHING',
    username, hash, digest(recovery));
  if (!result.changes) return res.status(409).json({ error: 'That username is already taken.' });
  if (req.sessionHash) run('DELETE FROM sessions WHERE hash=?', req.sessionHash);
  issueSession(res, result.lastInsertRowid);
  res.status(201).json({ recovery });
});
app.post('/api/login', loginLimit, async (req, res) => {
  const user = findUser(clean(req.body?.username));
  const password = req.body?.password;
  if (!validPassword(password) || !(await matches(password, user?.password))) {
    return res.status(401).json({ error: 'Username or password was incorrect.' });
  }
  if (findUser(user.username)?.password !== user.password) {
    return res.status(401).json({ error: 'Username or password was incorrect.' });
  }
  if (req.sessionHash) run('DELETE FROM sessions WHERE hash=?', req.sessionHash);
  issueSession(res, user.id);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  if (req.sessionHash) run('DELETE FROM sessions WHERE hash=?', req.sessionHash);
  res.clearCookie('cinetech', sessionOptions).json({ ok: true });
});
app.post('/api/reset/request', loginLimit, (req, res) => {
  const user = findUser(clean(req.body?.username));
  if (user?.recovery) run(`
    INSERT INTO resets VALUES (?,unixepoch(),NULL)
    ON CONFLICT(user_id) DO UPDATE SET requested=unixepoch(), approved_until=NULL
    WHERE resets.requested < unixepoch()-3600 AND COALESCE(resets.approved_until,0) <= unixepoch()
  `, user.id);
  res.json({ message: 'If the account is eligible, a request has been sent to the admin.' });
});
app.post('/api/reset/complete', loginLimit, async (req, res) => {
  const user = findUser(clean(req.body?.username));
  const code = clean(req.body?.code);
  const { password, confirm } = req.body || {};
  if (!validPassword(password) || password !== confirm) return invalid(res, 'Use 12–128 characters and matching passwords.');
  const failure = 'The recovery code or approved reset window is invalid.';
  if (!user?.recovery || !/^[a-f0-9]{64}$/.test(code) || digest(code) !== user.recovery) return invalid(res, failure);
  const nextCode = token();
  const hash = await passwordHash(password);
  const changed = transaction(() => {
    const result = run(`
      UPDATE users SET password=?, recovery=? WHERE id=? AND recovery=?
      AND EXISTS(SELECT 1 FROM resets WHERE user_id=? AND approved_until>unixepoch())
    `, hash, digest(nextCode), user.id, user.recovery, user.id);
    if (!result.changes) return false;
    run('DELETE FROM resets WHERE user_id=?', user.id);
    run('DELETE FROM sessions WHERE user_id=?', user.id);
    return true;
  });
  if (!changed) return invalid(res, failure);
  res.clearCookie('cinetech', sessionOptions).json({ recovery: nextCode });
});

app.get('/api/movies', (req, res) => res.json(movieList(clean(req.query.q).slice(0, 150))));
app.get('/api/movies/:id', (req, res) => {
  const id = movieId(req);
  const movie = findMovie(id);
  if (!movie) return missing(res, 'Movie not found.');
  const own = req.user ? get('SELECT id,rating,body,status FROM reviews WHERE movie_id=? AND user_id=?', id, req.user.id) : null;
  res.json({ movie, reviews: published(id), own: own || null });
});
app.put('/api/movies/:id/review', requireUser, reviewLimit, reviewNetworkLimit, async (req, res) => {
  if (req.user.restricted) return res.status(403).json({ error: 'Your account is restricted from posting reviews.' });
  const id = movieId(req);
  const movie = findMovie(id);
  const body = clean(req.body?.body).replace(/\s+/g, ' ');
  const rating = req.body?.rating;
  if (!movie) return missing(res, 'Movie not found.');
  if (body.length < 3 || body.length > 2000 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return invalid(res, 'Enter a 1–5 star rating and 3–2,000 characters of review text.');
  }
  const duplicate = repeatedReview(req.user.id, body, id);
  const review = get(`
    INSERT INTO reviews(movie_id,user_id,rating,body,status,reason)
    VALUES (?,?,?,?,'pending','Awaiting moderation')
    ON CONFLICT(movie_id,user_id) DO UPDATE SET rating=excluded.rating, body=excluded.body,
      status='pending', reason='Awaiting moderation', updated=unixepoch(), revision=reviews.revision+1
    RETURNING id, revision
  `, id, req.user.id, rating, body);
  let decision = 'pending';
  let reason = duplicate ? 'Repeated text across titles' : 'AI unavailable. Admin review needed.';
  if (!duplicate && enabled) {
    try {
      const result = await moderate(movie.title, body);
      decision = result.data.decision === 'publish' ? 'published' : 'pending';
      reason = result.data.reason.slice(0, 250);
    } catch (error) {
      if (!(error instanceof AiUnavailable)) console.error(error.name);
    }
  }
  run(`UPDATE reviews SET status=?,reason=? WHERE id=? AND revision=? AND status='pending'
       AND reason='Awaiting moderation' AND EXISTS (SELECT 1 FROM users WHERE id=? AND restricted=0)`,
  decision, reason, review.id, review.revision, req.user.id);
  const current = get('SELECT status FROM reviews WHERE id=?', review.id);
  res.status(current?.status === 'published' ? 200 : 202).json({ status: current?.status || 'deleted' });
});
app.delete('/api/movies/:id/review', requireUser, (req, res) => {
  run('DELETE FROM reviews WHERE movie_id=? AND user_id=?', movieId(req), req.user.id);
  res.json({ ok: true });
});
let activeQuestions = 0;
app.post('/api/movies/:id/ask', questionLimit, async (req, res) => {
  const question = clean(req.body?.question);
  const id = movieId(req);
  if (!findMovie(id)) return missing(res, 'Movie not found.');
  if (question.length < 3 || question.length > 300) return invalid(res, 'Enter a question of 3–300 characters.');
  if (activeQuestions >= 5) return res.status(429).json({ error: 'AI is busy. Please try again shortly.' });
  activeQuestions++;
  try {
    const { checked, total, demoChecked, topics } = await ask(question, published(id));
    res.json({ checked, total, demoChecked, topics });
  } catch (error) {
    res.status(503).json({ error: error instanceof AiUnavailable ? error.message : 'AI could not answer. Try again shortly.' });
  } finally {
    activeQuestions--;
  }
});

app.get('/api/admin', requireAdmin, (_req, res) => {
  const reviews = all(`
    SELECT r.id, r.body, r.rating, r.status, r.reason, r.user_id, u.username, u.restricted, m.title
    FROM reviews r JOIN movies m ON m.id=r.movie_id JOIN users u ON u.id=r.user_id
    WHERE r.status<>'published' ORDER BY r.status DESC,r.updated DESC LIMIT 100
  `);
  const resets = all(`
    SELECT u.id, u.username, r.requested, r.approved_until FROM resets r
    JOIN users u ON u.id=r.user_id WHERE r.requested > unixepoch()-86400
    ORDER BY r.requested DESC
  `);
  res.json({ reviews, resets });
});
app.post('/api/admin/movies', requireAdmin, (req, res) => {
  const title = clean(req.body?.title);
  const genre = clean(req.body?.genre);
  const description = clean(req.body?.description);
  const year = req.body?.year;
  const source = clean(req.body?.sourceId);
  if (title.length > 150 || !normalize(title) || !genre || genre.length > 100 ||
      !description || description.length > 600 || !Number.isInteger(year) || year < 1888 ||
      year > new Date().getFullYear() + 5 || source.length > 80) {
    return invalid(res, 'Enter a valid title, release year, genre, description, and optional catalog ID.');
  }
  const result = run(`
    INSERT INTO movies(title,normalized_title,year,genre,description,source_id)
    VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING
  `, title, normalize(title), year, genre, description, source.toLowerCase() || null);
  if (!result.changes) return res.status(409).json({ error: 'That movie is already in the catalog.' });
  res.status(201).json({ id: result.lastInsertRowid });
});
app.post('/api/admin/reviews/:id', requireAdmin, (req, res) => {
  const id = movieId(req);
  const action = req.body?.action;
  if (!['publish', 'hide', 'restrict'].includes(action)) return invalid(res, 'Unknown moderation action.');
  const review = get('SELECT user_id FROM reviews WHERE id=? AND demo=0', id);
  if (!review) return missing(res, 'Review not found.');
  transaction(() => {
    run('UPDATE reviews SET status=?, reason=?, revision=revision+1 WHERE id=?',
      action === 'publish' ? 'published' : 'hidden', 'Admin decision', id);
    if (action === 'restrict') run("UPDATE users SET restricted=1 WHERE id=? AND role='member'", review.user_id);
  });
  res.json({ ok: true });
});
app.post('/api/admin/resets/:id', requireAdmin, (req, res) => {
  const id = movieId(req);
  if (req.body?.action === 'deny') run('DELETE FROM resets WHERE user_id=?', id);
  else if (req.body?.action === 'approve') {
    const result = run('UPDATE resets SET approved_until=unixepoch()+1800 WHERE user_id=? AND requested>unixepoch()-86400', id);
    if (!result.changes) return missing(res, 'Reset request expired or missing.');
  } else return invalid(res, 'Unknown recovery action.');
  res.json({ ok: true });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use(express.static(resolve('public')));
app.use((error, _req, res, _next) => {
  if (error.status === 400 || error.status === 413) {
    return res.status(error.status).json({ error: 'Malformed or oversized request.' });
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong.' });
});
app.listen(port, host, () => console.log('CineTech is listening on http://' + host + ':' + port));
