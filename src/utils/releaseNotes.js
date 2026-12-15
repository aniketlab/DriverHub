/**
 * Parses GitHub Release Markdown bodies (both hand-written changelogs and
 * softprops/action-gh-release auto-generated release notes) into structured
 * Added / Improved / Fixed lists for in-app rendering.
 */
function cleanBulletText(line) {
  return String(line || '')
    .replace(/^[-*+•]\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+by\s+@[a-zA-Z0-9_-]+\s+in\s+https?:\/\/\S+$/i, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export function parseReleaseNotes(markdown) {
  const result = {
    added: [],
    improved: [],
    fixed: [],
    summary: ''
  };

  if (!markdown || typeof markdown !== 'string') {
    return result;
  }

  const lines = markdown.split(/\r?\n/);
  let currentSection = null;
  const summaryLines = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Ignore Full Changelog footer links
    if (/^\*\*full changelog\*\*:/i.test(trimmed) || /^full changelog:/i.test(trimmed)) {
      continue;
    }

    // Markdown headings
    if (/^#{1,4}\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^#{1,4}\s+/, '').toLowerCase();
      if (/(add|new feature|what'?s new|feature|highlight)/.test(heading)) {
        currentSection = 'added';
      } else if (/(fix|bug|hotfix|patch|resolved)/.test(heading)) {
        currentSection = 'fixed';
      } else if (/(improv|chang|enhanc|perf|ui|polish|refactor|update)/.test(heading)) {
        currentSection = 'improved';
      } else {
        currentSection = 'improved';
      }
      continue;
    }

    // Bullet item line
    if (/^[-*+•]\s+/.test(trimmed)) {
      const text = cleanBulletText(trimmed);
      if (!text) continue;

      if (currentSection) {
        result[currentSection].push(text);
        continue;
      }

      // Classify conventional commits / natural prefixes when no section heading was present
      const lower = text.toLowerCase();
      if (/^(feat|add|added|new)\b[:(\s]/i.test(lower)) {
        result.added.push(text.replace(/^feat(\([^)]+\))?:\s*/i, ''));
      } else if (/^(fix|fixed|bug|hotfix)\b[:(\s]/i.test(lower)) {
        result.fixed.push(text.replace(/^fix(\([^)]+\))?:\s*/i, ''));
      } else {
        result.improved.push(text.replace(/^(ui|style|perf|refactor|chore|docs)(\([^)]+\))?:\s*/i, ''));
      }
      continue;
    }

    if (!currentSection) {
      summaryLines.push(cleanBulletText(trimmed));
    }
  }

  result.summary = summaryLines.join(' ').trim();
  return result;
}

/**
 * Splits "Headline: longer explanation..." bullets into separate scannable title & detail parts.
 */
export function splitReleaseNoteItem(line) {
  const clean = String(line || '').trim();
  if (!clean) return { title: '', detail: '' };
  const idx = clean.indexOf(': ');
  if (idx > 2 && idx <= 76) {
    return {
      title: clean.slice(0, idx).trim(),
      detail: clean.slice(idx + 2).trim()
    };
  }
  return { title: clean, detail: '' };
}

export function formatReleaseDate(isoDate) {
  if (!isoDate) return '';
  try {
    return new Date(isoDate).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  } catch {
    return '';
  }
}
