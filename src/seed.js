import { normalize, run, get, transaction } from './db.js';

const films = [
  ['Coherence', 2013, 'Sci-fi / Thriller', 'A dinner party takes a strange turn as a comet passes overhead.',
    ['The dinner table tension builds through ordinary conversation.', 'The shifting realities reward a second viewing.', 'The handheld look makes the panic feel immediate.', 'The small cast sells the growing distrust.', 'The final stretch left me thinking about the characters’ choices.']],
  ['The Invitation', 2015, 'Thriller / Mystery', 'An invitation to a dinner party reopens old wounds.',
    ['The slow pacing makes the final stretch hit harder.', 'The dinner conversation creates a constant sense of dread.', 'The film uses grief to explain why the guests second-guess each other.', 'The ordinary house makes the suspense feel intimate.', 'The quiet performances made the awkward pauses work.']],
  ['Sing Street', 2016, 'Music / Romance', 'A teenager starts a band in 1980s Dublin.',
    ['The romance gives the band’s early rehearsals an emotional reason to matter.', 'The original songs made me want to listen again after the credits.', 'The sibling scenes were as memorable as the music.', 'The Dublin setting gives the story a lived-in quality.', 'The upbeat tone still leaves room for insecurity and doubt.']],
  ['The Nice Guys', 2016, 'Comedy / Mystery', 'Two investigators stumble into a case in 1970s Los Angeles.',
    ['The two leads carry the film with their comic timing.', 'The mystery gets tangled, but the jokes kept me engaged.', 'The 1970s setting adds personality to the detective story.', 'The physical comedy works especially well during the investigation.', 'The banter makes the quieter scenes fly by.']],
  ['Searching', 2018, 'Thriller / Mystery', 'A father searches for his missing daughter through her digital trail.',
    ['The screen-based storytelling makes the search unusually tense.', 'The pacing picks up as the clues begin to connect.', 'The family scenes gave the mystery more emotional weight.', 'The familiar computer interfaces made the story easy to follow.', 'The twists work because small details are visible early.']],
  ['Titanic', 1997, 'Drama / Romance', 'Two passengers from different worlds meet aboard the Titanic.',
    ['The romance between Jack and Rose gives the story its emotional center.', 'The sinking scenes build real suspense once the danger becomes clear.', 'The pacing felt leisurely during the early scenes on the ship.', 'The ship interiors made the historical setting feel tangible.', 'The musical score stayed with me after the ending.']]
];
const openings = [
  'I came in with few expectations.', 'This held my attention.', 'I liked it overall.', 'I can see why people revisit it.',
  'My reaction was mixed.', 'This was an interesting watch.', 'I was drawn in early.', 'I enjoyed the film.',
  'It grew on me.', 'Some parts worked better for me than others.'
];
const endings = ['I would recommend it with that in mind.', 'That was the part I remembered most.'];

export function seed() {
  transaction(() => {
    if (get("SELECT 1 FROM app_flags WHERE name='demo-seed-v1'")) return;
    for (let index = 0; index < 100; index++) {
      run("INSERT INTO users(username,role) VALUES (?, 'demo') ON CONFLICT DO NOTHING", 'demo_' + (index + 1));
    }
    for (const [title, year, genre, description, observations] of films) {
      run('INSERT OR IGNORE INTO movies(title,normalized_title,year,genre,description) VALUES (?,?,?,?,?)',
        title, normalize(title), year, genre, description);
      const movie = get('SELECT id FROM movies WHERE normalized_title=? AND year=?', normalize(title), year);
      for (let index = 0; index < 100; index++) {
        const user = get('SELECT id FROM users WHERE username=?', 'demo_' + (index + 1));
        const body = [openings[index % 10], observations[Math.floor(index / 10) % 5], endings[Math.floor(index / 50)]].join(' ');
        run(`INSERT OR IGNORE INTO reviews(movie_id,user_id,rating,body,status,reason,demo)
             VALUES (?,?,?,?,'published','Synthetic demo review',1)`, movie.id, user.id, 3 + index % 3, body);
      }
    }
    run("INSERT INTO app_flags VALUES ('demo-seed-v1')");
  });
}
