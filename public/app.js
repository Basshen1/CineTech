const main = document.querySelector('#main');
const dialog = document.querySelector('#account');
const account = document.querySelector('#account-content');
const accountLink = document.querySelector('#account-link');
const adminLink = document.querySelector('#admin-link');
let user = null;
let page = 0;
let mode = 'login';
let shown = 12;

function el(tag, value, cls) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (cls) node.className = cls;
  return node;
}
function button(text, action, cls = 'quiet') {
  const node = el('button', text, cls);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function link(text, href) {
  const node = el('a', text);
  node.href = href;
  return node;
}
function field(label, name, options = {}) {
  const wrapper = el('label', label);
  const input = el(options.tag || 'input');
  input.name = name;
  for (const [property, value] of Object.entries(options)) if (property !== 'tag') input[property] = value;
  wrapper.append(input);
  return wrapper;
}
async function api(url, method = 'GET', body = {}) {
  const options = method === 'GET' ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const res = await fetch('/api' + url, options);
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error || 'The request failed.');
  return payload;
}
function notice(text = '', isError = false) {
  const node = el('p', text, 'notice ' + (isError ? 'error' : 'muted'));
  node.setAttribute('role', 'status');
  return node;
}
function form(fields, text, send, resultArea = notice()) {
  const node = el('form', undefined, 'fields');
  const submit = el('button', text);
  node.append(...fields, el('div', undefined, 'actions'), resultArea);
  submit.type = 'submit';
  node.querySelector('.actions').append(submit);
  node.addEventListener('submit', async event => {
    event.preventDefault();
    resultArea.classList.remove('error');
    resultArea.textContent = 'Working…';
    submit.disabled = true;
    try {
      resultArea.textContent = await send(Object.fromEntries(new FormData(node)), node) || '';
    } catch (error) {
      resultArea.classList.add('error');
      resultArea.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  return node;
}
async function refreshUser() {
  ({ user } = await api('/me'));
  accountLink.textContent = user ? user.username : 'Sign in';
  adminLink.hidden = user?.role !== 'admin';
}
const usernameField = () => field('Username', 'username', { required: true, maxLength: 24, autocomplete: 'username' });
const passwordField = (label, name, fresh = false) => field(label, name, {
  type: 'password', required: true, minLength: 12, maxLength: 128, autocomplete: fresh ? 'new-password' : 'current-password'
});
function showCode(code, text) {
  account.replaceChildren(el('h2', text), el('p', 'Save this recovery code now. You’ll need it if you forget your password.'),
    el('code', code), button('Done', () => dialog.close()));
  account.firstChild.id = 'account-title';
}
function openAccount(next = 'login') {
  mode = next;
  const titles = { login: 'Sign in', register: 'Create an account', request: 'Request a password reset', reset: 'Choose a new password' };
  const h = el('h2', user ? 'Signed in as ' + user.username : titles[mode]);
  h.id = 'account-title';
  account.replaceChildren(h);
  if (!dialog.open) dialog.showModal();
  if (user) {
    account.append(form([], 'Sign out', async () => {
      await api('/logout', 'POST');
      await refreshUser();
      dialog.close();
      if (location.hash === '#admin') location.hash = '';
      else await route();
    }));
  } else if (mode === 'login') {
    account.append(form([usernameField(), passwordField('Password', 'password')], 'Sign in', async data => {
      await api('/login', 'POST', data);
      await refreshUser();
      dialog.close();
      await route();
    }), button('Create an account', () => openAccount('register')), button('Forgot password?', () => openAccount('request')));
  } else if (mode === 'register') {
    account.append(form([usernameField(), passwordField('Password (12+ characters)', 'password', true),
      passwordField('Confirm password', 'confirm', true)], 'Create account', async data => {
      const result = await api('/register', 'POST', data);
      await refreshUser();
      await route();
      showCode(result.recovery, 'Account created');
    }), button('Back to sign in', () => openAccount()));
  } else if (mode === 'request') {
    account.append(form([usernameField()], 'Send request', async data => (await api('/reset/request', 'POST', data)).message),
      button('Admin approved my request', () => openAccount('reset')), button('Back to sign in', () => openAccount()));
  } else {
    account.append(form([usernameField(), field('Recovery code', 'code', { required: true, maxLength: 64, autocomplete: 'off' }),
      passwordField('New password', 'password', true), passwordField('Confirm password', 'confirm', true)],
    'Reset password', async data => {
      const result = await api('/reset/complete', 'POST', data);
      showCode(result.recovery, 'Password changed');
    }), button('Back to sign in', () => openAccount()));
  }
  account.append(button('Close', () => dialog.close()));
}
async function renderCatalog() {
  main.replaceChildren(document.querySelector('#catalog').content.cloneNode(true));
  const grid = main.querySelector('#movies');
  const results = main.querySelector('#catalog-count');
  const search = main.querySelector('#search');
  let version = 0;
  async function load(query) {
    const expected = ++version;
    grid.replaceChildren(notice('Loading movies…'));
    try {
      const movies = await api('/movies?q=' + encodeURIComponent(query));
      if (expected !== version) return;
      results.textContent = movies.length + (movies.length === 1 ? ' movie' : ' movies');
      grid.replaceChildren();
      if (!movies.length) grid.append(notice('No movies found.'));
      for (const [index, movie] of movies.entries()) {
        const item = link('', '#movie-' + movie.id);
        item.className = 'card';
        const art = el('div', undefined, 'card-art tone-' + index % 6);
        art.append(el('h3', movie.title));
        const copy = el('div', undefined, 'card-copy');
        const rating = movie.average === null ? '' : '★ ' + movie.average + ' · ';
        const summary = movie.review_count ? rating + movie.review_count + ' reviews' : 'No reviews yet';
        copy.append(el('small', movie.year + ' · ' + movie.genre), el('p', movie.description),
          el('strong', summary, 'rating'));
        if (movie.demo_count) copy.append(el('small', movie.demo_count + ' demo reviews'));
        item.append(art, copy);
        grid.append(item);
      }
    } catch (error) {
      if (expected === version) grid.replaceChildren(notice(error.message, true));
    }
  }
  search.addEventListener('submit', event => {
    event.preventDefault();
    load(search.querySelector('input').value.trim());
  });
  await load('');
}
function reviewList(reviews, panel) {
  panel.replaceChildren();
  for (const review of reviews.slice(0, shown)) {
    const row = el('article', undefined, 'review');
    row.id = 'review-' + review.id;
    const meta = el('div', undefined, 'review-meta');
    meta.append(el('strong', review.demo ? 'Demo review' : review.username));
    if (review.rating !== null) meta.append(el('span', '★ ' + review.rating, 'rating'));
    row.append(meta, el('p', review.body));
    if (review.source) {
      const attribution = el('small', 'Critic review excerpt · ');
      attribution.append(link('Movie Reviews Dataset', review.source));
      row.append(attribution);
    }
    panel.append(row);
  }
  if (shown < reviews.length) panel.append(button('Show more reviews', () => {
    shown += 12;
    reviewList(reviews, panel);
  }));
}
function evidence(result, output, state) {
  output.replaceChildren();
  if (!result.checked) {
    output.append(el('p', 'There are no published reviews for this movie yet.'));
    return;
  }
  const coverage = 'Checked ' + result.checked + ' of ' + result.total + ' published reviews.';
  const demoNote = result.demoChecked ? ' Includes ' + result.demoChecked + ' synthetic demo reviews.' : '';
  output.append(el('p', coverage + demoNote, 'muted'));

  const stanceNames = {
    delivered: 'Worked or delivered',
    fell_short: 'Fell short or was missing',
    mixed: 'Mixed views',
    mentioned: 'No clear verdict'
  };

  function reviewLinks(matches) {
    const list = el('ul');
    for (const match of matches) {
      const row = el('li', '“' + match.quote + '” ');
      const index = state.reviews.findIndex(review => review.id === match.id);
      const excerpt = Boolean(state.reviews[index]?.source);
      const source = excerpt ? ' · Critic excerpt' : match.demo ? ' · Demo review' : '';
      row.append(el('small', stanceNames[match.stance] + source + ' '));
      row.append(button(excerpt ? 'Read excerpt' : 'Read full review', () => {
        const panel = main.querySelector('#reviews-list');
        if (index < 0 || !panel) {
          output.querySelector('.review-link-status').textContent = 'Refresh the movie page to load the latest reviews.';
          return;
        }
        shown = Math.max(shown, index + 1);
        reviewList(state.reviews, panel);
        const review = document.getElementById('review-' + match.id);
        review.classList.add('focused');
        review.tabIndex = -1;
        review.focus({ preventScroll: true });
        review.scrollIntoView({ block: 'center' });
      }));
      list.append(row);
    }
    return list;
  }

  for (const topic of result.topics) {
    const section = el('div', undefined, 'topic');
    section.append(el('h3', topic.topic), el('p', topic.summary));

    if (topic.pinned.length) section.append(el('strong', 'Pinned reviews'), reviewLinks(topic.pinned));
    if (topic.remaining.length) {
      const remaining = el('details');
      const count = topic.remaining.reduce((total, group) => total + group.reviews.length, 0);
      remaining.append(el('summary', 'More matching reviews (' + count + ')'));
      for (const group of topic.remaining) {
        remaining.append(el('strong', group.label), reviewLinks(group.reviews));
      }
      section.append(remaining);
    }
    if (topic.unverified && topic.count) {
      section.append(el('small', 'Excludes excerpts CineTech could not verify.'));
    }
    output.append(section);
  }
  const linkStatus = el('p', '', 'muted review-link-status');
  linkStatus.setAttribute('role', 'status');
  output.append(linkStatus);
}
async function renderMovie(id, version) {
  const [state, config] = await Promise.all([api('/movies/' + id), api('/config')]);
  if (version !== page) return;
  const { movie, reviews, own } = state;
  const detail = el('section', undefined, 'detail');
  const columns = el('div', undefined, 'columns');
  const left = el('div', undefined, 'stack');
  const right = el('div', undefined, 'stack');
  const reviewsPanel = el('section', undefined, 'panel');
  const reviewRows = el('div');
  reviewRows.id = 'reviews-list';
  reviewList(reviews, reviewRows);
  const demo = reviews.filter(review => review.demo).length;
  reviewsPanel.append(el('h2', 'Reviews (' + reviews.length + ')'));
  if (demo) reviewsPanel.append(el('p', demo + ' synthetic demo reviews are included.', 'muted'));
  if (!reviews.length) reviewsPanel.append(el('p', 'Be the first to review this movie.', 'muted'));
  reviewsPanel.append(reviewRows);
  const write = el('section', undefined, 'panel');
  write.append(el('h2', own ? 'Your review' : 'Write a review'));
  if (!user) write.append(button('Sign in to write a review', () => openAccount()));
  else if (user.restricted) write.append(notice('Your account is restricted from posting reviews.', true));
  else {
    if (own) write.append(el('p', 'Status: ' + own.status, 'muted'));
    const rating = field('Star rating', 'rating', { tag: 'select', required: true });
    for (let n = 1; n <= 5; n++) {
      const option = el('option', n + (n === 1 ? ' star' : ' stars'));
      option.value = n;
      option.selected = n === (own?.rating || 5);
      rating.lastChild.append(option);
    }
    write.append(form([rating, field('Review', 'body', { tag: 'textarea', required: true, minLength: 3,
      maxLength: 2000, value: own?.body || '' })], 'Submit review', async data => {
      await api('/movies/' + id + '/review', 'PUT', { ...data, rating: Number(data.rating) });
      await route();
    }));
    if (own) write.append(form([], 'Delete my review', async () => {
      if (!confirm('Delete your review for this movie?')) return 'Review kept.';
      await api('/movies/' + id + '/review', 'DELETE');
      await route();
    }));
  }
  const askPanel = el('section', undefined, 'panel accent');
  const output = el('div');
  output.setAttribute('aria-live', 'polite');
  const question = field('Your question', 'question', { required: true, minLength: 3, maxLength: 300, placeholder: 'Was the pacing slow?' });
  askPanel.append(el('h2', 'Ask the reviews'), el('p', 'Get answers with quotes from published reviews.', 'muted'));
  if (config.ai) {
    askPanel.append(form([question], 'Ask CineTech', async data => {
      output.replaceChildren();
      evidence(await api('/movies/' + id + '/ask', 'POST', data), output, state);
    }), output);
  } else askPanel.append(notice('AI is offline. Configure an OpenAI key to enable questions.'));
  left.append(write, reviewsPanel);
  right.append(askPanel);
  columns.append(left, right);
  detail.append(link('← Browse movies', '#'), el('h1', movie.title), el('p', movie.year + ' · ' + movie.genre, 'subtitle'),
    el('p', movie.description), columns);
  main.replaceChildren(detail);
}
async function renderAdmin(version) {
  const data = await api('/admin');
  if (version !== page) return;
  const panel = el('section', undefined, 'admin stack');
  const columns = el('div', undefined, 'columns');
  const editorial = el('div', undefined, 'stack');
  const catalog = el('section', undefined, 'panel');
  const moderation = el('section', undefined, 'panel');
  const resets = el('section', undefined, 'panel');
  catalog.append(el('h2', 'Add a movie'), form([
    field('Title', 'title', { required: true, maxLength: 150 }),
    field('Release year', 'year', { required: true, type: 'number', min: 1888, max: new Date().getFullYear() + 5 }),
    field('Genre', 'genre', { required: true, maxLength: 100 }),
    field('Description', 'description', { tag: 'textarea', required: true, maxLength: 600 }),
    field('External catalog ID (optional)', 'sourceId', { maxLength: 80 })
  ], 'Add movie', async (data, node) => {
    const movie = await api('/admin/movies', 'POST', { ...data, year: Number(data.year) });
    node.reset();
    return 'Movie added. Catalog ID ' + movie.id + '.';
  }));
  function action(label, url, value, status, cls) {
    return button(label, async event => {
      event.currentTarget.disabled = true;
      try {
        await api(url, 'POST', { action: value });
        await route();
      } catch (error) {
        status.textContent = error.message;
      }
    }, cls);
  }
  moderation.append(el('h2', 'Review moderation'));
  if (!data.reviews.length) moderation.append(el('p', 'No reviews in the queue.', 'muted'));
  for (const review of data.reviews) {
    const row = el('article', undefined, 'review');
    const controls = el('div', undefined, 'actions');
    const status = notice('', true);
    const url = '/admin/reviews/' + review.id;
    controls.append(action('Publish', url, 'publish', status), action('Keep hidden', url, 'hide', status));
    if (!review.restricted) controls.append(action('Restrict reviewer', url, 'restrict', status, 'quiet danger'));
    row.append(el('strong', review.title + ' · ' + review.username), el('p', review.body),
      el('small', review.status + ' · ' + review.reason), controls, status);
    moderation.append(row);
  }
  resets.append(el('h2', 'Password reset requests'));
  if (!data.resets.length) resets.append(el('p', 'No recent requests.', 'muted'));
  for (const reset of data.resets) {
    const row = el('article', undefined, 'review');
    const controls = el('div', undefined, 'actions');
    const status = notice('', true);
    const url = '/admin/resets/' + reset.id;
    controls.append(action('Approve for 30 minutes', url, 'approve', status), action('Deny', url, 'deny', status));
    row.append(el('strong', reset.username));
    if (reset.approved_until > Date.now() / 1000) row.append(el('small', 'Approved until ' + new Date(reset.approved_until * 1000).toLocaleTimeString()));
    row.append(controls, status);
    resets.append(row);
  }
  editorial.append(moderation, resets);
  columns.append(editorial, catalog);
  panel.append(link('← Browse movies', '#'), el('h1', 'Admin'), columns);
  main.replaceChildren(panel);
}
async function route() {
  const version = ++page;
  shown = 12;
  const hash = location.hash;
  const movie = hash.match(/^#movie-(\d+)$/);
  try {
    if (movie) {
      main.replaceChildren(notice('Loading movie…'));
      await renderMovie(movie[1], version);
    } else if (hash === '#admin') {
      await renderAdmin(version);
    } else await renderCatalog();
  } catch (error) {
    if (version === page) main.replaceChildren(notice(error.message, true), link('Browse movies', '#'));
  }
}
accountLink.addEventListener('click', () => openAccount());
adminLink.addEventListener('click', () => { location.hash = 'admin'; });
window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  route();
});
await refreshUser().catch(() => {});
await route();
