import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAssessmentPatch,
  extractAssessmentPatch,
  formatStreamingPatchText,
} from '../scripts/nash-assessment-patch.js';

function sampleAssessment() {
  return {
    id: 'test-1',
    company: 'Garanti BBVA',
    assessmentView: {
      contractVersion: 5,
      meta: {
        company: 'Garanti BBVA',
        score: 76,
        verdict: 'Go',
        cms: 'Custom CMS',
      },
      executive: {
        headline: 'Strong AEM Sites + Assets fit',
        summary: 'Recommended stack includes Dynamic Media Prime.',
      },
      architecture: {
        headline: 'AEM Cloud Service + Dynamic Media Prime',
        summary: 'Core cloud architecture.',
        recommendation: 'Deploy AEM Sites, Assets, and Dynamic Media Prime.',
      },
      solutions: [
        {
          name: 'AEM Sites as a Cloud Service',
          selection: 'recommended',
          role: 'Web CMS',
          rationale: 'Core banking web delivery.',
          requirements: ['REQ-01'],
        },
        {
          name: 'Dynamic Media Prime',
          selection: 'recommended',
          role: 'Media delivery',
          rationale: 'Basic image renditions.',
          requirements: ['REQ-09'],
          dependencies: ['AEM Assets'],
        },
      ],
      dimensions: [
        { dimension: 'Strategic Fit', score: 16, max: 20 },
        { dimension: 'Technical Fit', score: 15, max: 20 },
      ],
      dimensionDetails: [
        {
          dimension: 'Technical Fit',
          takeaway: 'Cloud architecture fits well.',
          scoreRationale: 'Minor media tier uncertainty.',
          criteria: [
            {
              criterion: 'Asset transformation',
              status: 'conditional',
              rationale: 'Prime tier may not cover adaptive video.',
            },
            {
              criterion: 'Security & SSO',
              status: 'supported',
              rationale: 'IMS + SAML supported.',
            },
          ],
          unknowns: ['Confirm video streaming volume.'],
        },
      ],
      evidence: [{ id: 'EV-1', source: 'GBI_DAM.xlsx', excerpt: 'Adaptive video required' }],
      confidence: [],
      requirements: [{ id: 'REQ-09', requirement: 'Adaptive video', fit: 'Partial' }],
    },
  };
}

test('extractAssessmentPatch parses fenced nash-patch block and strips it from prose', () => {
  const reply = [
    'Agreed — Dynamic Media Ultimate is the right tier for adaptive video and smart imaging.',
    '',
    '```nash-patch',
    JSON.stringify({
      summary: 'Upgrade Dynamic Media Prime to Ultimate',
      reason: 'SC override: adaptive video requires Ultimate tier',
      changes: [{ label: 'Recommended stack', detail: 'Dynamic Media Prime -> Dynamic Media Ultimate' }],
      patch: {
        solutions: [{
          op: 'replace',
          match: 'Dynamic Media Prime',
          value: {
            name: 'Dynamic Media Ultimate',
            selection: 'recommended',
            rationale: 'Covers adaptive video and advanced transformations.',
          },
        }],
      },
    }),
    '```',
  ].join('\n');

  const { cleanMarkdown, patch } = extractAssessmentPatch(reply);
  assert.equal(cleanMarkdown, 'Agreed — Dynamic Media Ultimate is the right tier for adaptive video and smart imaging.');
  assert.equal(patch.summary, 'Upgrade Dynamic Media Prime to Ultimate');
  assert.equal(patch.changes.length, 1);
  assert.equal(patch.patch.solutions[0].value.name, 'Dynamic Media Ultimate');
});

test('extractAssessmentPatch returns null patch for normal Q&A prose', () => {
  const reply = 'Dynamic Media Ultimate adds adaptive video streaming and 3D spin sets.';
  const { cleanMarkdown, patch } = extractAssessmentPatch(reply);
  assert.equal(cleanMarkdown, reply);
  assert.equal(patch, null);
});

test('formatStreamingPatchText hides incomplete patch fence while streaming', () => {
  const partial = 'Got it, updating to Ultimate.\n\n```nash-patch\n{"summary": "Upgrade';
  const { prose, draftingPatch } = formatStreamingPatchText(partial);
  assert.equal(prose, 'Got it, updating to Ultimate.');
  assert.equal(draftingPatch, true);
});

test('extractAssessmentPatch handles 2-backtick fences and early-closed patch object', () => {
  const reply = [
    'Aligning qualification to the December 2026 POV.',
    '',
    '``nash-patch',
    '{',
    '  "summary": "Align Rabobank qualification",',
    '  "reason": "POV keeps Bynder as external library",',
    '  "changes": [{ "label": "Architecture", "detail": "Bynder external" }],',
    '  "patch": {',
    '    "architecture": { "headline": "Rabobank Content Ops" },',
    '    "architectureBoundary": "Bynder external"',
    '  },',
    '  "solutions": [',
    '    { "op": "upsert", "value": { "name": "Bynder", "selection": "external" } }',
    '  ]',
    '}',
    '}',
    '```',
  ].join('\n');

  const { cleanMarkdown, patch } = extractAssessmentPatch(reply);
  assert.equal(cleanMarkdown, 'Aligning qualification to the December 2026 POV.');
  assert.ok(patch);
  assert.equal(patch.summary, 'Align Rabobank qualification');
  assert.equal(patch.patch.architecture.headline, 'Rabobank Content Ops');
  assert.equal(patch.patch.solutions[0].value.name, 'Bynder');
});

test('applyAssessmentPatch updates only targeted solution and criterion while preserving untouched data', () => {
  const assessment = sampleAssessment();
  const patchObj = {
    summary: 'Upgrade Dynamic Media Prime to Ultimate',
    reason: 'SC override: customer needs Ultimate tier',
    changes: [{ label: 'Solutions', detail: 'Dynamic Media Prime -> Dynamic Media Ultimate' }],
    patch: {
      solutions: [{
        op: 'replace',
        match: 'Dynamic Media Prime',
        value: {
          name: 'Dynamic Media Ultimate',
          selection: 'recommended',
          rationale: 'Supports adaptive video and smart imaging.',
        },
      }],
      architecture: {
        headline: 'AEM Cloud Service + Dynamic Media Ultimate',
      },
      dimensionDetails: [{
        dimension: 'Technical Fit',
        criteria: [{
          match: 'Asset transformation',
          criterion: 'Asset transformation',
          status: 'supported',
          rationale: 'Covered by Dynamic Media Ultimate.',
        }],
      }],
    },
  };

  const result = applyAssessmentPatch(assessment, patchObj, {
    author: 'vgabriel@adobe.com',
    now: 1700000000000,
  });

  // Untouched solution preserved; replaced solution keeps requirements/dependencies
  assert.equal(result.nextView.solutions.length, 2);
  assert.equal(result.nextView.solutions[0].name, 'AEM Sites as a Cloud Service');
  assert.equal(result.nextView.solutions[1].name, 'Dynamic Media Ultimate');
  assert.deepEqual(result.nextView.solutions[1].requirements, ['REQ-09']);
  assert.deepEqual(result.nextView.solutions[1].dependencies, ['AEM Assets']);

  // Architecture merged without losing summary/recommendation
  assert.equal(result.nextView.architecture.headline, 'AEM Cloud Service + Dynamic Media Ultimate');
  assert.equal(result.nextView.architecture.summary, 'Core cloud architecture.');

  // Untouched criterion preserved; targeted criterion updated
  const tech = result.nextView.dimensionDetails.find((d) => d.dimension === 'Technical Fit');
  assert.equal(tech.criteria.length, 2);
  assert.equal(tech.criteria[0].status, 'supported');
  assert.equal(tech.criteria[1].criterion, 'Security & SSO');

  // Untouched requirements & evidence preserved
  assert.equal(result.nextView.requirements.length, 1);
  assert.equal(result.nextView.evidence.length, 1);

  // Override recorded & previousView snapshot intact for Undo
  assert.equal(result.nextView.overrides.length, 1);
  assert.equal(result.nextView.overrides[0].author, 'vgabriel@adobe.com');
  assert.equal(result.previousView.solutions[1].name, 'Dynamic Media Prime');
});

test('extractAssessmentPatch strips ```nash-patch JSON fence with trailing info-string tokens', () => {
  const reply = [
    'Added Dynamic Media to the recommended AEM Assets scope.',
    '',
    '```nash-patch JSON',
    JSON.stringify({
      summary: 'Add Dynamic Media to Rabobank AEM Assets scope',
      reason: 'Per SC direction.',
      changes: [{ label: 'Recommended architecture', detail: 'Add Dynamic Media' }],
      patch: {
        solutions: [{ op: 'upsert', value: { name: 'Adobe Dynamic Media', selection: 'recommended' } }],
      },
    }),
    '```',
  ].join('\n');

  const { cleanMarkdown, patch } = extractAssessmentPatch(reply);
  assert.equal(cleanMarkdown, 'Added Dynamic Media to the recommended AEM Assets scope.');
  assert.ok(patch);
  assert.equal(patch.summary, 'Add Dynamic Media to Rabobank AEM Assets scope');
  assert.equal(patch.patch.solutions.length, 1);
});

test('applyAssessmentPatch upserts publicReferences with companion evidence so repair preserves them', () => {
  const assessment = sampleAssessment();
  const patchObj = {
    summary: 'Add verified public customer stories',
    reason: 'Verified Adobe customer stories for banking.',
    changes: [{ label: 'Customer references', detail: 'Add Bankwest' }],
    patch: {
      publicReferences: [{
        op: 'upsert',
        value: {
          title: 'Bankwest customer story',
          url: 'https://business.adobe.com/au/customer-success-stories/bankwest-case-study.html',
          kind: 'customer-story',
          relevance: 'Banking-sector Adobe Journey Optimizer & AEM Sites example.',
        },
      }],
    },
  };

  const result = applyAssessmentPatch(assessment, patchObj);
  assert.equal(result.nextView.publicReferences.length, 1);
  assert.equal(result.nextView.publicReferences[0].title, 'Bankwest customer story');
  assert.equal(result.nextView.publicReferences[0].kind, 'customer-story');
  const refId = result.nextView.publicReferences[0].id;
  const ev = result.nextView.evidence.find((e) => e.id === refId);
  assert.ok(ev);
  assert.equal(ev.type, 'public-source');
  assert.equal(ev.locator, result.nextView.publicReferences[0].url);
});
