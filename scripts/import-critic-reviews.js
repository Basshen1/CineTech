import { readFileSync } from 'node:fs';
import { importTitanicCriticReviews } from '../src/db.js';

const file = process.argv[2];
if (!file) throw new Error('Provide the path to CineTech-Titanic-50-critic-excerpts.json.');

const source = 'https://doi.org/10.5281/zenodo.14203180';
const excerpts = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(excerpts) || excerpts.length !== 50) {
  throw new Error('The import needs exactly 50 critic excerpts.');
}
const ids = new Set();
const bodies = new Set();
for (const item of excerpts) {
  if (item?.movie !== 'Titanic' || item.year !== 1997 || item.source !== source ||
      typeof item.source_review_id !== 'string' || !/^\d+$/.test(item.source_review_id) ||
      typeof item.reviewer !== 'string' || !item.reviewer.trim() || item.reviewer.length > 180 ||
      typeof item.review !== 'string' || !item.review.trim() || item.review.length > 400 ||
      ids.has(item.source_review_id) || bodies.has(item.review)) {
    throw new Error('An excerpt is invalid, belongs to a different source or movie, or is duplicated.');
  }
  ids.add(item.source_review_id);
  bodies.add(item.review);
}
console.table(importTitanicCriticReviews(excerpts));
