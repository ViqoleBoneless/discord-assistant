import test from 'node:test';
import assert from 'node:assert/strict';
import {detectLanguage} from '../src/i18n/policy.ts';
import {isConfirmation} from '../src/confirmation.ts';

test('Automatic language selection uses country before display language',()=>{
  assert.equal(detectLanguage(['en-TR'],'Europe/Istanbul'),'tr');
  assert.equal(detectLanguage(['tr-DE'],'Europe/Berlin'),'en');
  assert.equal(detectLanguage(['en-US'],'Europe/Istanbul'),'en');
  assert.equal(detectLanguage(['tr-TR'],'America/New_York'),'tr');
  assert.equal(detectLanguage(['en'],'Europe/Istanbul'),'tr');
  assert.equal(detectLanguage(['tr'],'Europe/Berlin'),'tr');
  assert.equal(detectLanguage([],'UTC'),'en');
});

test('Turkish and English confirmation words require an exact explicit match',()=>{
  for(const [tr,en] of [['ONAYLA','CONFIRM'],['GÖNDER','SEND'],['SİL','DELETE'],['AKTAR','TRANSFER']]){
    assert.equal(isConfirmation(tr,tr),true);
    assert.equal(isConfirmation(en,tr),true);
    for(const invalid of ['',en.toLowerCase(),en+' ', ' '+en,'yes','true']) assert.equal(isConfirmation(invalid,tr),false);
  }
  assert.equal(isConfirmation('SEND','SİL'),false);
});
