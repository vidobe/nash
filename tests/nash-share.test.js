import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExecBrief, buildShareBrief } from '../scripts/nash-share.js';

const SAMPLE = {
  company: 'Acme Retail',
  score: 78,
  verdict: 'Go',
  assessmentView: {
    executive: {
      headline: 'Strong AEM Sites + Assets fit for global relaunch',
      conditions: ['Confirm ERP product-feed latency', 'Validate multi-brand governance model'],
      nextAction: 'Schedule architecture workshop with VP Digital',
    },
    customerContext: {
      objectives: 'Launch 14 regional storefronts faster; Unify brand governance',
      challenges: 'Fragmented legacy CMS stack; Slow manual asset approvals',
    },
    valueMappings: [
      {
        customerNeed: 'Faster campaign turnaround',
        adobeCapability: 'AEM Sites Edge Delivery + AEM Assets',
        outcome: 'Cuts launch cycle from 3 weeks to 2 days',
      },
    ],
    solutions: [
      { product: 'Adobe Experience Manager Sites', selection: 'recommended' },
      { product: 'Adobe Experience Manager Assets', selection: 'recommended' },
      { product: 'Adobe Commerce', selection: 'alternative' },
    ],
    useCases: [
      { name: 'Multi-brand campaign launch', outcome: 'Cut page launch from 3 weeks to 2 days' },
      { name: 'Global DAM governance', outcome: 'Single approved asset library across 14 markets' },
    ],
  },
};

test('buildShareBrief formats Slack mrkdwn with verdict, stack, use cases, and link', () => {
  const out = buildShareBrief(SAMPLE, {
    format: 'slack',
    url: 'https://main--nash--vidobe.aem.page/session?id=123',
  });
  assert.match(out, /\*Nash Qualification: Acme Retail\*/);
  assert.match(out, /\*Verdict:\* Go \(78\/100\) — Strong AEM Sites \+ Assets fit/);
  assert.match(out, /\*Recommended stack:\* Adobe Experience Manager Sites, Adobe Experience Manager Assets/);
  assert.doesNotMatch(out, /Adobe Commerce/);
  assert.match(out, /• Multi-brand campaign launch — Cut page launch from 3 weeks to 2 days/);
  assert.match(out, /\*Key conditions \/ risks:\*/);
  assert.match(out, /\*Next action:\* Schedule architecture workshop/);
  assert.match(out, /<https:\/\/main--nash--vidobe\.aem\.page\/session\?id=123\|Open full Nash report>/);
});

test('buildShareBrief formats Teams markdown and handles qualitative/unscored assessments', () => {
  const qualitative = {
    company: 'Beta Bank',
    verdict: 'Conditional-Go',
    solutions: [{ name: 'Adobe Experience Manager Forms' }],
    assessmentView: {
      executive: { headline: 'Forms modernization looks viable pending security review' },
      solutions: [],
      useCases: [],
    },
  };
  const out = buildShareBrief(qualitative, {
    format: 'teams',
    url: 'https://main--nash--vidobe.aem.page/session?id=456',
  });
  assert.match(out, /\*\*Nash Qualification: Beta Bank\*\*/);
  assert.match(out, /\*\*Verdict:\*\* Conditional-Go — Forms modernization/);
  assert.match(out, /\*\*Recommended stack:\*\* Adobe Experience Manager Forms/);
  assert.match(out, /\[Open full Nash report\]\(https:\/\/main--nash--vidobe\.aem\.page\/session\?id=456\)/);
});

test('buildExecBrief outputs universal rich HTML and clean plain text without raw syntax', () => {
  const { text, html } = buildExecBrief(SAMPLE, {
    url: 'https://main--nash--vidobe.aem.page/session?id=123',
  });
  assert.match(text, /^Nash Qualification: Acme Retail/m);
  assert.match(text, /Verdict: Go \(78\/100\) — Strong AEM Sites \+ Assets fit/);
  assert.match(text, /Customer objectives:\n• Launch 14 regional storefronts faster/);
  assert.match(text, /Customer challenges:\n• Fragmented legacy CMS stack/);
  assert.match(text, /• Multi-brand campaign launch — Cut page launch from 3 weeks to 2 days/);
  assert.match(text, /Adobe value:\n• Faster campaign turnaround → AEM Sites Edge Delivery \+ AEM Assets: Cuts launch cycle/);
  assert.match(text, /Open full Nash report: https:\/\/main--nash--vidobe\.aem\.page\/session\?id=123/);
  assert.doesNotMatch(text, /\*\*|<https:/);

  assert.match(html, /<strong>Nash Qualification: Acme Retail<\/strong>/);
  assert.match(html, /<strong>Customer objectives:<\/strong>/);
  assert.match(html, /<strong>Customer challenges:<\/strong>/);
  assert.match(html, /<strong>Adobe value:<\/strong>/);
  assert.match(html, /<ul><li>Confirm ERP product-feed latency<\/li>/);
  assert.match(html, /<a href="https:\/\/main--nash--vidobe\.aem\.page\/session\?id=123">Open full Nash report<\/a>/);
});
