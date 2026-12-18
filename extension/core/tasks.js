// The baseline task set: 12 fixed inputs covering every Sassy Sidekick feature.
// The same tasks run on every model so the results table compares like with like.
// Page texts are short, made-up samples written for this benchmark.

import {
  roastSystem, roastUser, decodeParasSystem, remixUser,
  debateSystem, DEBATE_OPEN, judgeSystem, judgeUser, summarySystem,
} from '../prompts.js';
import { SCHEMAS, decodeParasCheck, judgeCheck } from './schemas.js';

const PAGES = {
  billionaire: {
    title: '17 Morning Habits of Billionaires That Will Change Your Life (Number 9 Is Shocking)',
    url: 'https://example.com/billionaire-habits',
    text: `Successful people don't sleep in. They wake at 3:45 a.m., drink a glass of lemon water blessed by a monk, and journal about gratitude for 45 minutes. Habit 1: Make your bed like a CEO. Habit 2: Cold showers, because comfort is the enemy of greatness. Habit 3: Read 200 pages before breakfast. Habit 9 will shock you: they never check email before noon, except when they do. Our research team (two interns and a podcast) found that 100% of billionaires breathe air. Sign up for our $499 Morning Mastery course to unlock habits 10 through 17. Limited spots available, forever.`,
  },
  bottle: {
    title: 'HydraMind Pro: The World\u2019s First AI-Powered Water Bottle',
    url: 'https://example.com/hydramind',
    text: `Meet HydraMind Pro, the water bottle that thinks so you don't have to. With 14 sensors, Bluetooth 5.3, and a proprietary Hydration Intelligence Engine, HydraMind learns your sip patterns and glows a gentle blue when it's time to drink water, which is when you are thirsty. Syncs with 47 apps. Battery lasts up to 9 hours. Dishwasher safe (lid only, bottle not included in warranty if wet). Join 2 million hydration pioneers. Subscription required for full sip analytics: $12.99 per month. Water sold separately.`,
  },
  recipe: {
    title: 'The Best Easy 10-Minute Scrambled Eggs',
    url: 'https://example.com/eggs',
    text: `Before we get to the eggs, let me tell you about the summer of 2009, when I backpacked through Tuscany and learned that life is like an egg: fragile, golden, and best enjoyed with friends. My grandmother never measured anything, and neither will I. Scroll past these 23 photos of my kitchen at golden hour. Also, this post contains affiliate links for a $340 copper pan. Ingredients: eggs. Instructions: scramble them. Prep time 10 minutes, reading time 26 minutes.`,
  },
  homework: {
    title: 'Opinion: It\u2019s Time to Ban Homework for Good',
    url: 'https://example.com/ban-homework',
    text: `Homework has outlived its usefulness. Students already spend six or seven hours a day in school, and piling on two more hours at night eats into sleep, exercise and family time. Studies of younger children find little link between homework and achievement, and the stress it causes is real. Wealthier families can hire tutors and give quiet places to work, so homework widens gaps instead of closing them. Countries with little homework still produce strong students. Schools should make class time count and let evenings belong to kids. It is time to ban homework for good.`,
  },
};

const PARAS_REMOTE = [
  'Remote work changed how teams communicate. Instead of tapping a colleague on the shoulder, people now write messages that wait in a queue until someone has time to answer.',
  'Managers worried that productivity would fall, but many companies found output stayed the same or improved, while office costs dropped sharply.',
  'The biggest challenge turned out to be onboarding: new hires struggle to learn unwritten rules when nobody is physically around to show them.',
];

const PARAS_COFFEE = [
  'Coffee is one of the most studied drinks in the world, and most research suggests moderate drinking is safe for healthy adults.',
  'Caffeine blocks adenosine, a chemical that builds up during the day and makes you feel sleepy, which is why coffee feels like a boost.',
  'Your body builds tolerance quickly, so the same cup gives a smaller lift after a few weeks of daily drinking.',
  'Drinking coffee late in the day can cut sleep quality even if you fall asleep easily, because caffeine stays in the body for hours.',
  'Experts usually suggest staying under about four cups a day and skipping it in the afternoon if sleep is a problem.',
];

const TRANSCRIPT = `USER: Homework teaches discipline and time management, which kids need later in life.

SIDEKICK: Discipline? Kids learn it from sports, music and chores too, and those don't steal their sleep. The article says homework widens gaps, and you're defending a tool that helps kids with tutors most.

USER: Then fix the gap with better support, not by removing practice. Practice is how you learn math.

SIDEKICK: Practice can happen in class, where a teacher can actually spot mistakes. Homework is practice with no coach and a tired kid at 10 p.m.

USER: Class time is limited. Short, focused homework extends learning without eating the whole evening.`;

const t = (id, mode, title, schemaKey, system, messages, maxTokens, extraCheck) => ({
  id, mode, title, schema: SCHEMAS[schemaKey], system, messages, maxTokens, extraCheck,
});

export const TASKS = [
  t('roast-listicle', 'Roast', 'Clickbait billionaire listicle', 'roast', roastSystem(2), [{ role: 'user', content: roastUser(PAGES.billionaire) }], 600),
  t('roast-product', 'Roast', 'Overhyped AI water bottle', 'roast', roastSystem(2), [{ role: 'user', content: roastUser(PAGES.bottle) }], 600),
  t('roast-recipe', 'Roast', 'Recipe blog with a life story', 'roast', roastSystem(2), [{ role: 'user', content: roastUser(PAGES.recipe) }], 600),

  t('select-blockchain', 'Decode selection', 'Blockchain consensus as Harry Potter', 'decodeParas', decodeParasSystem('Harry Potter'),
    [{ role: 'user', content: remixUser(['Proof-of-stake consensus selects validators in proportion to their staked collateral; validators who sign conflicting blocks are slashed, forfeiting part of their stake, which aligns economic incentives with honest block production.']) }], 1200, decodeParasCheck(1)),
  t('select-tos', 'Decode selection', 'Terms of service as Marvel', 'decodeParas', decodeParasSystem('Marvel'),
    [{ role: 'user', content: remixUser(['Licensee hereby grants Licensor a non-exclusive, worldwide, royalty-free, sublicensable license to use, reproduce, modify and distribute User Content in connection with the Services, which survives termination of this Agreement.']) }], 1200, decodeParasCheck(1)),
  t('select-quantum', 'Decode selection', 'Quantum entanglement as football', 'decodeParas', decodeParasSystem('Football'),
    [{ role: 'user', content: remixUser(['Entangled particles share a joint quantum state, so measuring one instantly determines the correlated outcome of measuring the other, regardless of distance, though this cannot be used to send information faster than light.']) }], 1200, decodeParasCheck(1)),

  t('decode-remote-3', 'Decode page', '3 paragraphs on remote work as Minecraft', 'decodeParas', decodeParasSystem('Minecraft'),
    [{ role: 'user', content: remixUser(PARAS_REMOTE) }], 2500, decodeParasCheck(PARAS_REMOTE.length)),
  t('decode-coffee-5', 'Decode page', '5 paragraphs on coffee as Formula 1', 'decodeParas', decodeParasSystem('Formula 1'),
    [{ role: 'user', content: remixUser(PARAS_COFFEE) }], 3500, decodeParasCheck(PARAS_COFFEE.length)),

  t('debate-open', 'Debate', 'Open a debate against a homework ban', 'debate', debateSystem(1, PAGES.homework),
    [{ role: 'user', content: DEBATE_OPEN }], 450),
  t('debate-rebuttal', 'Debate', 'Answer a user rebuttal mid-debate', 'debate', debateSystem(1, PAGES.homework), [
    { role: 'user', content: DEBATE_OPEN },
    { role: 'assistant', content: JSON.stringify({ reply: 'This piece says homework should be banned. Wrong: homework is where kids learn to work without a teacher holding their hand, and a small, focused dose is the cheapest tutoring a school can give. Defend banning practice, I dare you.', user_winning: 50, tactic: 'reframe' }) },
    { role: 'user', content: 'Practice without feedback just repeats mistakes. Kids get feedback in class, not at the kitchen table at 10 p.m.' },
  ], 450),

  t('judge', 'Judge', 'Score a 3-round debate', 'judge', judgeSystem(), [{ role: 'user', content: judgeUser(PAGES.homework, TRANSCRIPT) }], 700, judgeCheck),
  t('summary', 'Summary', 'Summarize the same debate', 'summary', summarySystem(),
    [{ role: 'user', content: `ARTICLE: ${PAGES.homework.title}\n\nDEBATE:\n${TRANSCRIPT.replace(/^USER:/gm, 'YOU:')}` }], 400),
];
