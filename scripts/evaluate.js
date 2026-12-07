import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { moderate, ask, enabled, model } from '../src/ai.js';
import { get, published } from '../src/db.js';
import { seed } from '../src/seed.js';
import { moderationCases, questionCases } from './eval-fixtures.js';

if (!enabled) {
  console.error('Set OPENAI_API_KEY in .env before running the live evaluation.');
  process.exit(1);
}
const section = process.argv[2];
if (!['moderation', 'qa'].includes(section)) {
  console.error('Run npm run evaluate -- moderation or npm run evaluate -- qa.');
  process.exit(1);
}
const override = process.argv[3];
const cases = override ? JSON.parse(readFileSync(override, 'utf8')) : section === 'moderation' ? moderationCases : questionCases;
if (!Array.isArray(cases) || !cases.length) throw new Error('Provide a JSON array of labeled cases.');
seed();
mkdirSync('data/evaluation', { recursive: true });
const rows = [];
for (const [index, fixture] of cases.entries()) {
  try {
    if (section === 'moderation') {
      const { data, usage, durationMs } = await moderate(fixture.movie, fixture.review, false);
      rows.push({ ...fixture, actual: data.decision, reason: data.reason, usage, durationMs });
    } else {
      const movie = fixture.movie
        ? get('SELECT id,title FROM movies WHERE title=? AND year=?', fixture.movie, fixture.year)
        : get('SELECT id,title FROM movies WHERE id=?', fixture.seedId);
      if (!movie) throw new Error('Add movie before evaluation.');
      const reviews = published(movie.id).filter(review => override ? !review.demo : review.demo);
      const result = await ask(fixture.question, reviews, false);
      rows.push({ ...fixture, movie: movie.title, ...result, actual: result.topics.map(topic => topic.count) });
    }
  } catch (error) {
    rows.push({ ...fixture, error: error.message });
  }
  console.log(index + 1 + '/' + cases.length);
  writeFileSync('data/evaluation/' + section + '-rows.json', JSON.stringify(rows, null, 2));
}
const valid = rows.filter(row => !row.error);
const sum = (items, map) => items.reduce((total, item) => total + map(item), 0);
const input = sum(valid, row => row.usage?.input_tokens || 0);
const output = sum(valid, row => row.usage?.output_tokens || 0);
const lunaCost = model === 'gpt-6-luna' && valid.length
  ? 100 * (input * 0.10 + output * 0.50) / (1_000_000 * valid.length)
  : null;
const base = {
  model, dataset: override ? 'User-supplied cases' : 'Synthetic development fixtures',
  attempts: rows.length, completed: valid.length, provider_or_input_errors: rows.length - valid.length,
  avgMs: valid.length ? Math.round(sum(valid, row => row.durationMs || 0) / valid.length) : null,
  inputTokens: input, outputTokens: output, estimatedUsdPer100Completed: lunaCost
};
const ratio = (n, d) => d ? n / d : null;
const count = (expected, actual) => valid.filter(row => row.expected === expected && row.actual === actual).length;
let scores;
let chart;
if (section === 'moderation') {
  const tp = count('flag', 'flag'), tn = count('publish', 'publish');
  const fp = count('publish', 'flag'), fn = count('flag', 'publish');
  scores = { tp, tn, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn) };
  chart = [['True positives', tp], ['True negatives', tn], ['False positives', fp], ['False negatives', fn]];
} else {
  const exact = valid.filter(row => JSON.stringify(row.actual) === JSON.stringify(row.expected)).length;
  scores = { exactCountAccuracy: ratio(exact, rows.length), humanGroundingReview: 'Pending manual review' };
  chart = [['Exact count match', exact], ['Different count', valid.length - exact], ['Request error', rows.length - valid.length]];
}
const metrics = { ...base, ...scores };
writeFileSync('data/evaluation/' + section + '-metrics.json', JSON.stringify(metrics, null, 2));
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const table = Object.entries(metrics).map(([key, value]) =>
  '<tr><th scope="row">' + escape(key) + '</th><td>' + escape(value ?? 'Unavailable') + '</td></tr>').join('');
const bars = chart.map(([label, value]) =>
  '<li><span>' + escape(label) + ' — ' + value + '</span><meter min="0" max="' + rows.length + '" value="' + value + '"></meter></li>').join('');
writeFileSync('data/evaluation/' + section + '-report.html',
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>CineTech evaluation</title>' +
  '<style>body{font:16px/1.5 system-ui;margin:3rem auto;width:min(90%,44rem)}th,td{text-align:left;padding:.3rem .75rem;border-bottom:1px solid #ccc}li{margin:.8rem 0}meter{display:block;width:100%;height:1.4rem}</style>' +
  '<h1>CineTech evaluation · ' + section + '</h1><table>' + table + '</table><h2>Outcomes</h2><ul>' + bars + '</ul></html>');
console.log(metrics);
if (!valid.length) process.exitCode = 1;
