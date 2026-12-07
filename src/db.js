import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const path = resolve(process.env.DATABASE_PATH || 'data/cinetech.sqlite');
mkdirSync(dirname(path), { recursive: true });
const db = new DatabaseSync(path);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT, recovery TEXT, role TEXT NOT NULL DEFAULT 'member',
    restricted INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS movies (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, normalized_title TEXT NOT NULL,
    year INTEGER NOT NULL, genre TEXT NOT NULL, description TEXT NOT NULL,
    source_id TEXT UNIQUE, UNIQUE(normalized_title, year)
  );
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    movie_id INTEGER NOT NULL REFERENCES movies(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), body TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'published', 'hidden')),
    reason TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(movie_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS reviews_movie_status ON reviews(movie_id, status);
  CREATE TABLE IF NOT EXISTS resets (
    user_id INTEGER PRIMARY KEY REFERENCES users(id), requested INTEGER NOT NULL,
    approved_until INTEGER
  );
  CREATE TABLE IF NOT EXISTS usage (
    day TEXT PRIMARY KEY, calls INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_flags (name TEXT PRIMARY KEY);
`);
const prepared = new Map();
function query(sql) {
  if (!prepared.has(sql)) prepared.set(sql, db.prepare(sql));
  return prepared.get(sql);
}
export const get = (sql, ...args) => query(sql).get(...args);
export const all = (sql, ...args) => query(sql).all(...args);
export const run = (sql, ...args) => query(sql).run(...args);
export function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim();
}
export function movieList(search) {
  const term = normalize(search);
  return all(`
    SELECT m.*, COUNT(r.id) AS review_count, ROUND(AVG(r.rating), 1) AS average,
           COALESCE(SUM(r.demo), 0) AS demo_count
    FROM movies m LEFT JOIN reviews r ON r.movie_id=m.id AND r.status='published'
    WHERE instr(m.normalized_title, ?) OR instr(lower(m.genre), lower(?)) OR CAST(m.year AS TEXT)=?
    GROUP BY m.id ORDER BY m.title LIMIT 100
  `, term, search, search);
}
export const published = id => all(`
  SELECT r.id, r.rating, r.body, r.demo, u.username, r.updated
  FROM reviews r JOIN users u ON u.id=r.user_id
  WHERE r.movie_id=? AND r.status='published' ORDER BY r.id
`, id);
