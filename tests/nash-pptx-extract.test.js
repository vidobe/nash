import test from 'node:test';
import assert from 'node:assert/strict';

import { extractPptxTextFromZip } from '../blocks/nash-session/nash-session.js';

const enc = (str) => new TextEncoder().encode(str);
const dec = (u8) => new TextDecoder().decode(u8);

test('extractPptxTextFromZip reads slides in presentation order with notes and SmartArt', () => {
  const zip = {
    'ppt/presentation.xml': enc(
      '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>',
    ),
    'ppt/_rels/presentation.xml.rels': enc(
      '<Relationships>'
      + '<Relationship Target="slides/slide1.xml" Id="rId1"/>'
      + '<Relationship Id="rId2" Target="slides/slide2.xml"/>'
      + '</Relationships>',
    ),
    'ppt/slides/slide2.xml': enc(
      '<p:sld><a:p><a:r><a:t>Rabobank &amp; Adobe POV 2027</a:t></a:r></a:p>'
      + '<a:fld type="slidenum"><a:t>1</a:t></a:fld></p:sld>',
    ),
    'ppt/slides/_rels/slide2.xml.rels': enc(
      '<Relationships>'
      + '<Relationship Id="rId1" Target="../notesSlides/notesSlide2.xml"/>'
      + '<Relationship Id="rId2" Target="../diagrams/data1.xml"/>'
      + '</Relationships>',
    ),
    'ppt/notesSlides/notesSlide2.xml': enc(
      '<p:notes><a:p><a:r><a:t>Focus on AEM Cloud &amp; AEP integration.</a:t></a:r></a:p></p:notes>',
    ),
    'ppt/diagrams/data1.xml': enc(
      '<dgm:dataModel><a:p><a:r><a:t>Edge Delivery</a:t></a:r></a:p></dgm:dataModel>',
    ),
    'ppt/slides/slide1.xml': enc(
      '<p:sld><a:p><a:r><a:t>Architecture Roadmap</a:t></a:r></a:p></p:sld>',
    ),
  };

  const text = extractPptxTextFromZip(zip, dec);
  assert.match(text, /### Slide 1\nRabobank & Adobe POV 2027/);
  assert.match(text, /Edge Delivery/);
  assert.match(text, /\[Speaker Notes\]\nFocus on AEM Cloud & AEP integration\./);
  assert.match(text, /### Slide 2\nArchitecture Roadmap/);
  assert.ok(text.indexOf('Rabobank & Adobe POV 2027') < text.indexOf('Architecture Roadmap'));
});

test('extractPptxTextFromZip falls back to numeric slide order when presentation.xml is absent', () => {
  const zip = {
    'ppt/slides/slide10.xml': enc('<p:sld><a:p><a:r><a:t>Tenth</a:t></a:r></a:p></p:sld>'),
    'ppt/slides/slide2.xml': enc('<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>'),
    'ppt/slides/slide1.xml': enc('<p:sld><a:p><a:r><a:t>First</a:t></a:r></a:p></p:sld>'),
  };

  const text = extractPptxTextFromZip(zip, dec);
  assert.ok(text.indexOf('First') < text.indexOf('Second'));
  assert.ok(text.indexOf('Second') < text.indexOf('Tenth'));
});
