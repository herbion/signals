const VARIABLE = /\{\w+\}/g;

/**
 * Splits the template one send drew into an opening line and the plain item,
 * so a grouped message can show a single opener with the items under it:
 *
 *   main     "✅ Ваша довідка {customField1} → Готова"
 *   variant  "🏗️ Будівництво завершено: ваша довідка {customField1} → Готова"
 *   => opener "🏗️ Будівництво завершено:", content = the main template
 *
 * The two are told apart by the text a variant shares with the main template.
 * Whatever the variant has before it is its opener. The item is the main
 * template from the line the shared text starts on, so a main template with
 * an opening line of its own ("🎉 Вітаю…\n**{type}** → …") loses that line too.
 *
 * Returns null when there are no variants or the split could lose something
 * (a variable outside the shared text); the message is then used whole.
 */
export function splitForBatch(rule, template) {
  const main = rule.message_template ?? '';
  const variants = rule.message_variants ?? [];

  if (template !== main) return splitVariant(main, template);

  for (const variant of variants) {
    const split = splitVariant(main, variant);
    if (split) return { opener: split.mainOpener, content: split.content };
  }
  return null;
}

function splitVariant(main, variant) {
  const shared = dropSharedLineEnding(main, longestSharedText(main, variant));
  if (!shared) return null;

  const sharedInMain = main.slice(shared.mainStart, shared.mainStart + shared.length);
  const variables = main.match(VARIABLE) ?? [];
  if (!variables.length || !variables.every((v) => sharedInMain.includes(v))) return null;

  const before = variant.slice(0, shared.variantStart);
  const after = variant.slice(shared.variantStart + shared.length);
  // A variable there belongs to one work package, so it cannot head several,
  // and dropping it would lose information.
  if (before.match(VARIABLE) || after.match(VARIABLE)) return null;

  const firstVisible = shared.mainStart + sharedInMain.search(/\S/);
  const lineStart = main.lastIndexOf('\n', firstVisible - 1) + 1;
  return {
    opener: before.trim() || null,
    mainOpener: main.slice(0, lineStart).trim() || null,
    content: main.slice(lineStart),
  };
}

/**
 * Two opening lines can happen to end alike ("…ще більше роботи" / "…багато
 * роботи"), which makes that word look like the start of the shared text.
 * When the shared text begins partway through a line and carries on past it,
 * it really begins at the line break -- unless that line end holds a variable,
 * which makes it part of the item.
 */
function dropSharedLineEnding(main, shared) {
  if (!shared) return null;
  const { mainStart, variantStart, length } = shared;
  const text = main.slice(mainStart, mainStart + length);
  const lineBreak = text.indexOf('\n');
  const startsLine = mainStart === 0 || main[mainStart - 1] === '\n';
  if (lineBreak <= 0 || startsLine || text.slice(0, lineBreak).match(VARIABLE)) return shared;
  return { mainStart: mainStart + lineBreak, variantStart: variantStart + lineBreak, length: length - lineBreak };
}

/** Longest common substring, ignoring case ("Ваша" / "ваша") and cut at whole words. */
function longestSharedText(main, variant) {
  const a = foldCase(main);
  const b = foldCase(variant);
  let best = { mainStart: 0, variantStart: 0, length: 0 };
  let previous = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] !== b[j - 1]) continue;
      current[j] = previous[j - 1] + 1;
      if (current[j] > best.length) best = { mainStart: i - current[j], variantStart: j - current[j], length: current[j] };
    }
    previous = current;
  }

  // "нова довідка" and "ваша довідка" also share the "а": leave that letter
  // with its word, and never cut an emoji's surrogate pair in half.
  let { mainStart, variantStart, length } = best;
  while (length > 0 && (insideWord(main, mainStart) || insideWord(variant, variantStart))) {
    mainStart += 1;
    variantStart += 1;
    length -= 1;
  }
  while (length > 0 && (insideWord(main, mainStart + length) || insideWord(variant, variantStart + length))) {
    length -= 1;
  }
  return length > 0 ? { mainStart, variantStart, length } : null;
}

/** Lower-cased only when that keeps every index in place. */
function foldCase(text) {
  const lower = text.toLowerCase();
  return lower.length === text.length ? lower : text;
}

function insideWord(text, index) {
  if (index <= 0 || index >= text.length) return false;
  if (/[\uDC00-\uDFFF]/.test(text[index])) return true;
  return /[\p{L}\p{N}]/u.test(text[index - 1]) && /[\p{L}\p{N}]/u.test(text[index]);
}
