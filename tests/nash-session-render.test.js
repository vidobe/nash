import assert from 'node:assert/strict';
import test from 'node:test';
import { assessmentProjection } from '../scripts/nash-assessment-contract.js';
import { renderDossier } from '../blocks/nash-session/nash-session.js';

function canonicalViewFixture() {
  const names = [
    'Strategic Fit',
    'Technical Fit',
    'Functional Coverage',
    'Commercial Viability',
    'Competitive Position',
    'Delivery Risk',
    'AI & Agentic Fit',
  ];
  return {
    schemaVersion: 2,
    meta: {
      company: 'Acme Bank',
      score: 76,
      verdict: 'Go',
      scoringStatus: 'scored',
      solutions: ['aem'],
      summary: 'Strong fit for governed multi-channel content delivery.',
    },
    executive: {
      headline: 'Strong AEM Sites fit with clear governance value',
      summary: 'Acme Bank needs governed reusable content across web and mobile.',
      conditions: ['Confirm cloud residency requirements'],
      nextAction: 'Schedule architecture workshop with security lead.',
    },
    context: {
      objectives: 'Unify editorial workflows; Reduce time to publish',
      challenges: 'Fragmented CMS instances; Slow mobile content updates',
    },
    dimensions: names.map((dimension, i) => ({
      dimension,
      rating: 4,
      scored: i === 6 ? 0 : 12,
      max: i === 6 ? 0 : 15,
      weight: i === 6 ? 'Upside' : '15%',
      notes: `${dimension} rubric note.`,
      evidenceRefs: ['E1'],
    })),
    dimensionDetails: names.map((name) => ({
      name,
      takeaway: `${name} takeaway headline.`,
      scoreRationale: `${name} detailed rubric rationale grounded in evidence.`,
      scoreBasis: 'rubric',
      criteria: [{
        criterion: `${name} core criterion`,
        status: 'met',
        explanation: 'Verified in customer RFP.',
        evidenceRefs: ['E1'],
      }],
      unknowns: [`Confirm ${name} sign-off owner`],
      gateRefs: [],
      sections: [],
      evidenceRefs: ['E1'],
    })),
    confidence: names.map((dimension) => ({
      dimension,
      level: 'Medium',
      factRefs: ['E1'],
      assumptions: 'Current architecture remains stable.',
      unknowns: `Confirm ${dimension} sign-off owner`,
      scoreChanger: `Validate ${dimension} executive sponsor.`,
    })),
    evidence: [{
      id: 'E1',
      type: 'customer-document',
      source: 'Acme RFP.pdf',
      claim: 'Customer requires multi-channel content fragments and workflow approval.',
    }],
    architecture: {
      headline: 'AEM as a Cloud Service',
      summary: 'Governed headless and hybrid delivery.',
      recommendation: 'Lead with AEM Sites as a Cloud Service.',
    },
    solutions: [{
      name: 'AEM Sites',
      deployment: 'AEM as a Cloud Service',
      role: 'Core content foundation',
      selection: 'recommended',
      rationale: 'Meets governance and multi-channel needs.',
      requirementIds: ['REQ-01'],
      dependencies: [],
    }],
    useCases: [{
      title: 'Governed multi-channel publishing',
      persona: 'Content Author',
      journey: 'Author once and publish to web and mobile.',
      solutions: ['AEM Sites'],
      outcome: 'Faster compliant launches.',
      proof: 'Live Content Fragment API demo.',
    }],
    requirements: [{
      id: 'REQ-01',
      requirement: 'Multi-channel content reuse',
      fit: 'covered',
      status: 'Covered',
      response: 'Supported natively via Content Fragments.',
      solution: 'AEM Sites',
      evidenceRefs: ['E1'],
    }],
    competitors: [],
    deliveryPath: [],
    publicReferences: [],
    reportMarkdown: '# Acme Bank\n\n## Overview\n\nStrong fit for governed multi-channel content delivery.',
  };
}

test('renderDossier renders canonical assessmentView without throwing and shows editorial sections', () => {
  const view = canonicalViewFixture();
  const projection = assessmentProjection(view);
  const html = renderDossier({
    id: 'test-acme',
    company: 'Acme Bank',
    solutions: ['aem'],
    ...projection,
  });

  const disclosures = html.match(/class="nash-ed-disclosure"/g) || [];
  assert.equal(disclosures.length, 7);
  assert.match(html, /id="ed-rationale"/);
  assert.match(html, /id="ed-arch-ai"/);
  assert.match(html, /class="nash-ed-rail__tree"/);
  assert.match(html, /class="nash-ed-rail__progress"/);
  assert.match(html, /class="nash-ed-rail__share"/);
  assert.match(html, /Strategic Fit takeaway headline\./);
  assert.match(html, /Strategic Fit detailed rubric rationale grounded in evidence\./);
  assert.match(html, /<strong class="nash-ed-ink">Strategic Fit:<\/strong>\s*Confirm Strategic Fit sign-off owner/);
  assert.doesNotMatch(html, /<strong>\s*<\/strong>/);
});

test('renderDossier renders published canonical assessmentView even when reportMarkdown is empty', () => {
  const view = canonicalViewFixture();
  const projection = assessmentProjection(view);
  const html = renderDossier({
    id: 'published-acme',
    published: true,
    company: 'Acme Bank',
    solutions: ['aem'],
    ...projection,
    reportMarkdown: '',
  });

  const disclosures = html.match(/class="nash-ed-disclosure"/g) || [];
  assert.equal(disclosures.length, 7);
  assert.match(html, /id="ed-rationale"/);
  assert.match(html, /class="nash-ed-rail__tree"/);
  assert.doesNotMatch(html, /Preparing the assessment/);
});
