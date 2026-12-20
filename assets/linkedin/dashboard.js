const view = document.querySelector('#view');
const dialog = document.querySelector('#record-dialog');
const number = new Intl.NumberFormat();
const monthLabel = new Intl.DateTimeFormat('en', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const fullMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthNames = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const sections = new Map([
  ['Network', ['Connections', 'Invitations', 'Company Follows', 'Member_Follows', 'Notes']],
  ['Posts and engagement', ['Shares', 'Comments', 'Reactions', 'Votes', 'Rich_Media', 'Events', 'Saved_Items']],
  ['Job search', ['Jobs/Job Applications', 'Jobs/Saved Jobs', 'SavedJobAlerts', 'Jobs/Job Seeker Preferences', 'Jobs/Job Applicant Saved Answers', 'Job Applicant Saved Screening Question Responses', 'Job Applicant Saved Screening Question Responses_1']],
  ['Activity and ads', ['messages', 'SearchQueries', 'Ads Clicked', 'LAN Ads Engagement', 'Ad_Targeting', 'Inferences_about_you', 'Topical_profile_inferences_alpha']],
  ['Profile and learning', ['Profile', 'Profile Summary', 'Positions', 'Education', 'Skills', 'Certifications', 'Organizations', 'Learning', 'LearningCoachMessages', 'learning_coach_messages', 'learning_role_play_messages', 'guide_messages', 'Reviews']],
  ['Account and verification', ['Registration', 'Email Addresses', 'PhoneNumbers', 'Logins', 'Security Challenges', 'Verifications/Verifications', 'Private_identity_asset']],
  ['Services Marketplace', ['Services Marketplace/Engagements', 'Services Marketplace/Opprtunities']],
]);
const displayNames = {
  Ad_Targeting: 'Ad targeting', Inferences_about_you: 'Inferences about you',
  LearningCoachMessages: 'Learning coach transcripts', learning_coach_messages: 'Learning coach messages',
  Member_Follows: 'Member follows', Private_identity_asset: 'Private identity assets',
  Rich_Media: 'Uploaded media', SavedJobAlerts: 'Saved job alerts', Saved_Items: 'Saved items',
  SearchQueries: 'Search queries', Topical_profile_inferences_alpha: 'Topical profile inferences',
  'Services Marketplace/Opprtunities': 'Marketplace opportunities',
  'Services Marketplace/Engagements': 'Marketplace engagements',
  'Job Applicant Saved Screening Question Responses_1': 'Job applicant screening responses (2)',
};
const datasets = new Map();
let archiveReady = false;
let activeCompany = '';
let focusCompanyDirectory = false;

function element(tag, className = '', content = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== '') node.textContent = content;
  return node;
}

function link(label, href, className = '') {
  const node = element('a', className, label);
  node.href = href;
  return node;
}

function button(label, handler, className = 'button') {
  const control = element('button', className, label);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

function datasetName(key) {
  const name = displayNames[key] ?? key.split('/').at(-1).replaceAll('_', ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function archiveHash(key) {
  return `#archive/${encodeURIComponent(key)}`;
}

function empty(message = 'No records in this export.') {
  return element('p', 'muted', message);
}

function get(key) {
  return datasets.get(key) ?? { columns: [], rows: [] };
}

function count(key) {
  return get(key).rows.length;
}

function field(table, name) {
  const index = table.columns.indexOf(name);
  return row => (row[index] ?? '').trim();
}

function column(key, name) {
  const table = get(key);
  return table.rows.map(field(table, name));
}

function ranked(values) {
  const counts = new Map();
  for (const value of values) {
    if (!value || !value.trim()) continue;
    const normalized = value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    if (!counts.has(normalized)) counts.set(normalized, { label: value.trim(), count: 0 });
    counts.get(normalized).count += 1;
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function utcMonth(year, month) {
  return month >= 1 && month <= 12 ? Number(year) * 12 + Number(month) - 1 : null;
}

function toMonth(value) {
  const date = value.trim();
  if (!date) return null;
  const iso = date.match(/^(\d{4})[-/](\d{1,2})(?:[-/]|$)/);
  if (iso) return utcMonth(iso[1], iso[2]);
  const us = date.match(/^([0-9]{1,2})\/\d{1,2}\/(\d{4}|\d{2})\b/);
  if (us) return utcMonth(us[2].length === 2 ? 2000 + Number(us[2]) : us[2], us[1]);
  const named = date.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b.{0,24}?\b(\d{4})\b/i);
  if (named) return utcMonth(named[2], monthNames.indexOf(named[1].toLowerCase()) + 1);
  if (/^\d{13}$/.test(date)) {
    const timestamp = new Date(Number(date));
    return utcMonth(timestamp.getUTCFullYear(), timestamp.getUTCMonth() + 1);
  }
  return null;
}

function monthDate(key) {
  return new Date(Date.UTC(Math.floor(key / 12), key % 12));
}

function monthSeries(values) {
  const months = new Map();
  for (const value of values) {
    const month = toMonth(value);
    if (month !== null) months.set(month, (months.get(month) ?? 0) + 1);
  }
  return months;
}

function intro(title, subtitle) {
  const node = element('div', 'intro');
  node.append(element('h1', '', title), element('p', '', subtitle));
  return node;
}

function card(title, subtitle = '', action = null) {
  const node = element('section', 'card');
  const head = element('div', 'card-header');
  const copy = element('div');
  copy.append(element('h2', '', title));
  if (subtitle) copy.append(element('p', '', subtitle));
  head.append(copy);
  if (action) head.append(action);
  node.append(head);
  return node;
}

function grid(...cards) {
  const node = element('div', 'grid');
  node.append(...cards);
  return node;
}

function metrics(items) {
  const block = element('div', 'metrics');
  for (const [title, value, note, href] of items) {
    const item = href ? link('', href, 'metric') : element('div', 'metric');
    item.append(element('span', 'metric-label', title), element('strong', 'metric-value', number.format(value)));
    if (note) item.append(element('span', 'metric-note', note));
    block.append(item);
  }
  return block;
}

function selectOptions(entries, label) {
  const node = element('select');
  node.setAttribute('aria-label', label);
  for (const [value, text] of entries) {
    const option = element('option', '', text);
    option.value = value;
    node.append(option);
  }
  return node;
}

function drawTimeline(target, values, span) {
  target.replaceChildren();
  const months = monthSeries(values);
  if (!months.size) {
    target.append(empty('No dated records available.'));
    return;
  }
  const end = Math.max(...months.keys());
  const first = Math.min(...months.keys());
  const start = span ? Math.max(first, end - span + 1) : first;
  const periods = Array.from({ length: end - start + 1 }, (_, index) => start + index);
  const peak = Math.max(...periods.map(period => months.get(period) ?? 0));
  const step = Math.max(1, 10 ** Math.floor(Math.log10(peak / 4)));
  const ceiling = Math.ceil(peak / (4 * step)) * 4 * step;
  const chart = element('div', 'vertical-chart');
  chart.setAttribute('aria-hidden', 'true');
  const axis = element('div', 'y-labels');
  const plot = element('div', 'plot');
  const ticks = element('div', 'x-labels');
  for (let index = 4; index >= 0; index--) axis.append(element('span', '', number.format(ceiling * index / 4)));
  const details = element('details', 'chart-data');
  details.append(element('summary', '', 'Monthly counts'));
  const list = element('dl');
  let total = 0;
  for (const [index, period] of periods.entries()) {
    const value = months.get(period) ?? 0;
    const date = monthDate(period);
    total += value;
    const bar = element('div', value === peak ? 'column strong' : 'column');
    const fill = element('span');
    fill.style.height = `${value / ceiling * 100}%`;
    if (!value) fill.dataset.zero = '';
    bar.title = `${fullMonth.format(date)} · ${number.format(value)}`;
    bar.append(fill);
    plot.append(bar);
    if ([0, Math.floor(periods.length / 3), Math.floor(periods.length * 2 / 3), periods.length - 1].includes(index)) {
      ticks.append(element('span', '', monthLabel.format(date)));
    }
    list.append(element('dt', '', fullMonth.format(date)), element('dd', '', number.format(value)));
  }
  chart.append(axis, plot, ticks);
  details.append(list);
  const missing = values.length - [...months.values()].reduce((sum, value) => sum + value, 0);
  const totalText = `${number.format(total)} in this period` + (missing ? ` · ${number.format(missing)} undated in export` : '');
  target.append(chart, element('p', 'range-note', totalText), details);
}

function timeline(title, entries, defaultSpan = '24') {
  const controls = element('div', 'controls');
  const series = selectOptions(entries.map(([label], index) => [index, label]), 'Activity series');
  if (entries.length > 1) controls.append(series);
  const range = selectOptions([['12', '12 months'], ['24', '24 months'], ['0', 'All time']], 'Timeline range');
  range.value = defaultSpan;
  controls.append(range);
  const node = card(title, 'Records by month', controls);
  const chart = element('div');
  const render = () => {
    const [, key, fieldName] = entries[Number(series.value)];
    drawTimeline(chart, column(key, fieldName), Number(range.value));
  };
  series.addEventListener('change', render);
  range.addEventListener('change', render);
  render();
  node.append(chart);
  return node;
}

function barChart(values, limit = 7, onSelect = null) {
  if (!values.length) return empty('No values available.');
  const list = element('div', 'bars');
  const maximum = Math.max(...values.map(value => value.count));
  for (const { label, count: value } of values.slice(0, limit)) {
    const item = onSelect ? button('', () => onSelect(label), 'bar') : element('div', 'bar');
    const name = element('span', 'bar-label', label);
    name.append(element('strong', '', number.format(value)));
    const track = element('span', 'bar-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = element('span', 'bar-fill');
    fill.style.width = `${value / maximum * 100}%`;
    track.append(fill);
    item.append(name, track);
    list.append(item);
  }
  return list;
}

function barCard(title, subtitle, values, limit, onSelect, action) {
  const node = card(title, subtitle, action);
  node.append(barChart(values, limit, onSelect));
  return node;
}

function externalLink(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    const a = link(value, url.href);
    a.target = '_blank';
    a.rel = 'noreferrer noopener';
    return a;
  } catch {
    return null;
  }
}

function showRecord(title, table, row) {
  document.querySelector('#record-title').textContent = title;
  const fields = document.querySelector('#record-fields');
  fields.replaceChildren();
  table.columns.forEach((name, index) => {
    const value = row[index];
    if (!value) return;
    const description = element('dd');
    description.append(externalLink(value) ?? document.createTextNode(value));
    fields.append(element('dt', '', name), description);
  });
  if (!fields.children.length) fields.append(element('dt', '', 'No populated fields'));
  dialog.showModal();
}

function records(key, options = {}) {
  const table = get(key);
  const root = element('div', 'records');
  if (!table.rows.length) {
    root.append(empty());
    return root;
  }
  const defaultColumns = table.columns.filter((_, index) => table.rows.some(row => row[index]?.trim())).slice(0, 5);
  const indices = (options.columns ?? defaultColumns).map(name => table.columns.indexOf(name)).filter(index => index >= 0);
  const toolbar = element('div', 'toolbar');
  const label = element('label', 'search-field', options.searchLabel ?? 'Search records');
  const search = element('input');
  search.type = 'search';
  search.placeholder = options.placeholder ?? 'Search all fields';
  label.append(search);
  toolbar.append(label);

  let filter;
  if (options.filter) {
    const [columnName, initialValue] = options.filter;
    const values = ranked(column(key, columnName)).map(entry => entry.label).sort((a, b) => a.localeCompare(b));
    filter = selectOptions([['', `All ${columnName.toLowerCase()} values`], ...values.map(value => [value, value])], columnName);
    filter.value = initialValue;
    if (filter.selectedIndex < 0) filter.value = '';
    const filterLabel = element('label', '', columnName);
    filterLabel.append(filter);
    toolbar.append(filterLabel);
  }

  const outer = element('div', 'table-wrap');
  const tableNode = element('table');
  tableNode.setAttribute('aria-label', datasetName(key));
  const header = tableNode.createTHead().insertRow();
  for (const index of indices) header.append(element('th', '', table.columns[index]));
  header.append(element('th', '', 'Details'));
  const body = tableNode.createTBody();
  outer.append(tableNode);
  const nav = element('div', 'pagination');
  const status = element('span');
  status.setAttribute('aria-live', 'polite');
  const actions = element('div', 'controls');
  let page = 0;
  const pageSize = 15;
  const prev = button('Previous', () => { page--; render(); });
  const next = button('Next', () => { page++; render(); });
  actions.append(prev, next);
  nav.append(status, actions);
  root.append(toolbar, outer, nav);

  const render = () => {
    const query = search.value.trim().toLocaleLowerCase();
    const filterValue = filter?.value.toLocaleLowerCase();
    const rowFilter = options.filter ? field(table, options.filter[0]) : null;
    const matched = table.rows.filter(row => (
      (!filterValue || rowFilter(row).toLocaleLowerCase() === filterValue)
      && (!query || row.some(value => value.toLocaleLowerCase().includes(query)))
    ));
    const start = page * pageSize;
    body.replaceChildren();
    for (const row of matched.slice(start, start + pageSize)) {
      const tr = body.insertRow();
      for (const index of indices) tr.insertCell().append(element('span', 'cell-text', row[index] || '—'));
      tr.insertCell().append(button('View', () => showRecord(datasetName(key), table, row)));
    }
    outer.hidden = !matched.length;
    prev.disabled = page === 0;
    next.disabled = start + pageSize >= matched.length;
    status.textContent = matched.length
      ? `${number.format(start + 1)}–${number.format(Math.min(start + pageSize, matched.length))} of ${number.format(matched.length)} records`
      : 'No matching records.';
  };
  search.addEventListener('input', () => { page = 0; render(); });
  filter?.addEventListener('change', () => { page = 0; render(); });
  render();
  return root;
}

const networkTimeline = ['Connections', 'Connections', 'Connected On'];
const postTimeline = ['Posts', 'Shares', 'Date'];
const messageTimeline = ['Messages', 'messages', 'DATE'];
const applicationTimeline = ['Applications', 'Jobs/Job Applications', 'Application Date'];

function openCompany(company) {
  activeCompany = company;
  focusCompanyDirectory = true;
  if (location.hash === '#network') render();
  else location.hash = '#network';
}

function overview() {
  const companies = ranked(column('Connections', 'Company'));
  return [
    intro('Your LinkedIn at a glance', 'Explore the people, posts and activity in your LinkedIn data export.'),
    metrics([
      ['Connections', count('Connections'), `${number.format(companies.length)} unique company names`, '#network'],
      ['Posts shared', count('Shares'), `${number.format(count('Comments'))} comments in your export`, '#content'],
      ['Messages', count('messages'), `${number.format(new Set(column('messages', 'CONVERSATION ID').filter(Boolean)).size)} conversations`, '#activity'],
      ['Job applications', count('Jobs/Job Applications'), `${number.format(ranked(column('Jobs/Job Applications', 'Company Name')).length)} unique company names`, '#careers'],
    ]),
    grid(
      timeline('Activity over time', [networkTimeline, messageTimeline, postTimeline, applicationTimeline]),
      barCard('Top companies in your network', 'From the company field on each connection', companies, 7, openCompany),
    ),
    grid(
      barCard('Engagement', 'Actions recorded in the export', [
        { label: 'Reactions given', count: count('Reactions') },
        { label: 'Comments made', count: count('Comments') },
        { label: 'Poll votes', count: count('Votes') },
        { label: 'Posts shared', count: count('Shares') },
      ], 4, null, link('See engagement →', '#content')),
      barCard('Archive inventory', 'CSV files by section', [...groupedFiles()].map(([label, files]) => ({ label, count: files.length })), 8, null, link('Browse files →', '#archive')),
    ),
  ];
}

function network() {
  const companies = ranked(column('Connections', 'Company'));
  const directory = card('Connection directory', 'Search by name, company or role.');
  directory.id = 'network-directory';
  directory.append(records('Connections', {
    columns: ['First Name', 'Last Name', 'Company', 'Position', 'Connected On'],
    searchLabel: 'Find a connection', placeholder: 'Name, company or role', filter: ['Company', activeCompany],
  }));
  const charts = grid(
    barCard('Companies in your network', 'Select a company to filter the directory.', companies, 10, openCompany),
    barCard('Most common roles', 'Titles as listed by connections', ranked(column('Connections', 'Position')), 10),
  );
  charts.classList.add('equal');
  return [
    intro('Your network', 'See where your connections work and how your network has grown.'),
    metrics([
      ['Connections', count('Connections')], ['Companies represented', companies.length, 'Unique company names in connections'],
      ['Companies followed', count('Company Follows'), '', archiveHash('Company Follows')],
      ['Member follow records', count('Member_Follows'), '', archiveHash('Member_Follows')],
    ]),
    grid(timeline('Network activity', [networkTimeline, ['Invitations', 'Invitations', 'Sent At'], ['Company follows', 'Company Follows', 'Followed On'], ['Member follow activity', 'Member_Follows', 'Date']]),
      barCard('Invitations by direction', 'As labelled by LinkedIn', ranked(column('Invitations', 'Direction')), 5, null, link('View invitations →', archiveHash('Invitations')))),
    charts,
    directory,
  ];
}

function recentPosts() {
  const key = 'Shares';
  const table = get(key);
  const node = card('Recent posts', 'Text, visibility and original links from your shares.', link('View all posts →', archiveHash(key)));
  const date = field(table, 'Date');
  const text = field(table, 'ShareCommentary');
  const url = field(table, 'ShareLink');
  const sharedUrl = field(table, 'SharedUrl');
  const visibility = field(table, 'Visibility');
  for (const row of [...table.rows].sort((a, b) => date(b).localeCompare(date(a))).slice(0, 6)) {
    const post = element('article', 'post');
    post.append(element('div', 'post-date', [date(row), visibility(row)].filter(Boolean).join(' · ')));
    const body = text(row);
    if (body) post.append(element('p', '', body.length > 340 ? `${body.slice(0, 340).trimEnd()}…` : body));
    const a = externalLink(url(row) || sharedUrl(row));
    const buttons = element('div', 'controls');
    buttons.append(button('Read export record', () => showRecord('Post', table, row)));
    if (a) {
      a.textContent = url(row) ? 'Open on LinkedIn ↗' : 'Open shared link ↗';
      buttons.append(a);
    }
    post.append(buttons);
    node.append(post);
  }
  if (!table.rows.length) node.append(empty());
  return node;
}

function content() {
  return [
    intro('Posts & engagement', 'Review what you shared and how you interacted with other posts.'),
    metrics([
      ['Posts shared', count('Shares'), '', archiveHash('Shares')],
      ['Comments made', count('Comments'), '', archiveHash('Comments')],
      ['Reactions given', count('Reactions'), '', archiveHash('Reactions')],
      ['Poll votes', count('Votes'), '', archiveHash('Votes')],
    ]),
    grid(timeline('Posting and engagement over time', [postTimeline, ['Comments', 'Comments', 'Date'], ['Reactions', 'Reactions', 'Date'], ['Poll votes', 'Votes', 'Date']]),
      barCard('Reactions by type', 'Reactions you gave', ranked(column('Reactions', 'Type')), 9)),
    recentPosts(),
  ];
}

function careers() {
  const key = 'Jobs/Job Applications';
  const companies = ranked(column(key, 'Company Name'));
  const applications = card('Application directory', 'Search company names, titles and application details.');
  applications.append(records(key, { columns: ['Application Date', 'Company Name', 'Job Title'], filter: ['Company Name', ''] }));
  return [
    intro('Job search', 'Explore your applications, saved jobs and alerts.'),
    metrics([
      ['Applications', count(key), '', archiveHash(key)], ['Companies applied to', companies.length, 'Unique company names in applications'],
      ['Saved jobs', count('Jobs/Saved Jobs'), '', archiveHash('Jobs/Saved Jobs')], ['Saved alerts', count('SavedJobAlerts'), '', archiveHash('SavedJobAlerts')],
    ]),
    grid(timeline('Job search over time', [applicationTimeline, ['Saved jobs', 'Jobs/Saved Jobs', 'Saved Date']]),
      barCard('Most applied-to companies', 'Recorded applications by company', companies, 8)),
    applications,
  ];
}

function activity() {
  const folders = ranked(column('messages', 'FOLDER'));
  const ads = ranked(column('LAN Ads Engagement', 'Action'));
  return [
    intro('Activity', 'Explore messaging, searches, ads, sign-ins and account activity.'),
    metrics([
      ['Messages', count('messages'), '', archiveHash('messages')], ['Searches', count('SearchQueries'), '', archiveHash('SearchQueries')],
      ['Ad clicks', count('Ads Clicked'), '', archiveHash('Ads Clicked')], ['Logins', count('Logins'), '', archiveHash('Logins')],
    ]),
    grid(timeline('Activity over time', [messageTimeline, ['Searches', 'SearchQueries', 'Time'], ['Ad clicks', 'Ads Clicked', 'Ad clicked Date'], ['Ad engagement', 'LAN Ads Engagement', 'Date'], ['Logins', 'Logins', 'Login Date'], ['Security challenges', 'Security Challenges', 'Challenge Date']]),
      barCard('Most repeated searches', 'Search text grouped without case differences', ranked(column('SearchQueries', 'Search Query')), 7, null, link('View queries →', archiveHash('SearchQueries')))),
    grid(barCard('Message folders', 'As labelled by LinkedIn', folders, 9, null, link('View messages →', archiveHash('messages'))),
      barCard('Ad engagement actions', 'LinkedIn Audience Network activity', ads, 8, null, link('View engagement →', archiveHash('LAN Ads Engagement')))),
  ];
}

function profile() {
  const skills = card('Skills', '', link('View skill records →', archiveHash('Skills')));
  const tags = element('ul', 'tags');
  for (const skill of column('Skills', 'Name').filter(Boolean)) tags.append(element('li', '', skill));
  skills.append(tags.children.length ? tags : empty());
  const experience = card('Experience', '', link('View positions →', archiveHash('Positions')));
  experience.append(records('Positions', { columns: ['Title', 'Company Name', 'Started On', 'Finished On'] }));
  const education = card('Education', '', link('View education →', archiveHash('Education')));
  education.append(records('Education', { columns: ['School Name', 'Degree Name', 'Start Date', 'End Date'] }));
  return [
    intro('Profile & learning', 'Explore your experience, skills, credentials and LinkedIn Learning history.'),
    metrics([
      ['Positions', count('Positions'), '', archiveHash('Positions')], ['Skills', count('Skills'), '', archiveHash('Skills')],
      ['Certifications', count('Certifications'), '', archiveHash('Certifications')],
      ['Learning items', count('Learning'), `${number.format(column('Learning', 'Content Completed At (if completed)').filter(Boolean).length)} marked completed`, archiveHash('Learning')],
    ]),
    grid(timeline('Learning over time', [['Last watched', 'Learning', 'Content Last Watched Date (if viewed)'], ['Completed', 'Learning', 'Content Completed At (if completed)']]),
      barCard('Learning formats', 'Types of content in the learning export', ranked(column('Learning', 'Content Type')), 8)),
    experience, education, skills,
  ];
}

function groupedFiles() {
  const groups = new Map();
  const assigned = new Set();
  for (const [label, keys] of sections) {
    const files = keys.filter(key => datasets.has(key));
    files.forEach(key => assigned.add(key));
    if (files.length) groups.set(label, files);
  }
  const other = [...datasets.keys()].filter(key => !assigned.has(key));
  if (other.length) groups.set('Other files', other);
  return groups;
}

function archiveSummary(key) {
  const table = get(key);
  if (!table.rows.length) return null;
  const date = table.columns.find(name => {
    if (!/(?:date|time| on| at)$/i.test(name) && !/\bdate\b/i.test(name)) return false;
    return monthSeries(column(key, name)).size > 0;
  });
  const categories = table.columns.map(name => ({ name, values: ranked(column(key, name)) }));
  const category = categories.find(({ name, values }) => (
    /(?:type|status|category|visibility|direction|action|folder|confirmed|primary|organization|company name|authority)$/i.test(name)
    && values.length > 0 && values.length < table.rows.length
  ));
  const visuals = [];
  if (date) visuals.push(timeline(`${datasetName(key)} over time`, [[date, key, date]], '12'));
  if (category) visuals.push(barCard(`Records by ${category.name.toLowerCase()}`, 'Most frequent values in the file', category.values, 8));
  if (!visuals.length && table.rows.length > 1) {
    const populated = table.columns.map((name, index) => ({ label: name, count: table.rows.filter(row => row[index]?.trim()).length }));
    visuals.push(barCard('Field coverage', 'Records with a value in each field', populated.sort((a, b) => b.count - a.count), 8));
  }
  if (visuals.length > 1) return grid(...visuals);
  return visuals[0] ?? null;
}

function browse(key) {
  const fallback = datasets.has('Connections') ? 'Connections' : datasets.keys().next().value;
  const current = datasets.has(key) ? key : fallback;
  const groups = groupedFiles();
  const node = card('Export files', `${number.format(datasets.size)} CSV files · ${number.format([...datasets.values()].reduce((total, file) => total + file.rows.length, 0))} records`);
  const chooser = element('div', 'toolbar');
  const label = element('label', '', 'Choose an export file');
  const select = element('select');
  for (const [group, files] of groups) {
    const optgroup = element('optgroup');
    optgroup.label = group;
    for (const file of files) {
      const option = element('option', '', `${datasetName(file)} (${number.format(count(file))})`);
      option.value = file;
      optgroup.append(option);
    }
    select.append(optgroup);
  }
  select.value = current ?? '';
  select.addEventListener('change', () => { location.hash = archiveHash(select.value); });
  label.append(select);
  chooser.append(label);
  node.append(chooser);
  const output = [intro('Browse all files', 'Search rows, open full records and review charts for individual export files.'), node];
  if (!current) return [...output, empty('No CSV files were found.')];
  const recordsCard = card(datasetName(current), datasets.get(current).path);
  recordsCard.append(records(current));
  const summary = archiveSummary(current);
  if (summary) output.push(summary);
  output.push(recordsCard);
  return output;
}

const views = {
  overview: ['Overview', overview], network: ['Network', network], content: ['Posts & engagement', content],
  careers: ['Job search', careers], activity: ['Activity', activity], profile: ['Profile & learning', profile],
  archive: ['Browse all files', browse],
};

function render() {
  if (!archiveReady) return;
  const [hash, encoded] = location.hash.slice(1).split('/');
  const page = Object.hasOwn(views, hash) ? hash : 'overview';
  let key = '';
  try { key = decodeURIComponent(encoded ?? ''); } catch { /* An invalid bookmark opens the default file. */ }
  const [label, createView] = views[page];
  document.querySelector('#view-name').textContent = label;
  for (const a of document.querySelectorAll('#navigation a')) {
    if (a.hash === `#${page}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  view.replaceChildren(...createView(key));
  if (page === 'network' && focusCompanyDirectory) {
    const directory = document.querySelector('#network-directory');
    directory.scrollIntoView({ block: 'start' });
    directory.querySelector('select')?.focus({ preventScroll: true });
    focusCompanyDirectory = false;
  }
}

window.addEventListener('hashchange', () => {
  if (!focusCompanyDirectory) window.scrollTo(0, 0);
  render();
});

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  document.querySelector('#main').focus();
});

try {
  const response = await fetch('/api/linkedin-export', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  for (const table of payload.datasets) datasets.set(table.path.replace(/\.csv$/i, ''), table);
  const exported = payload.name.match(/(\d{2})-(\d{2})-(\d{4})/);
  if (exported) {
    const date = new Date(Date.UTC(Number(exported[3]), Number(exported[1]) - 1, Number(exported[2])));
    const label = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
    document.querySelector('#export-date').textContent = `Exported ${label} · Local`;
  }
  archiveReady = true;
  render();
} catch (error) {
  console.error('LinkedIn export could not be loaded.', error);
  view.replaceChildren(intro('LinkedIn archive', 'The export could not be loaded. Start the local dashboard server with python scripts/serve_linkedin.py and reload this page.'));
} finally {
  view.setAttribute('aria-busy', 'false');
}
