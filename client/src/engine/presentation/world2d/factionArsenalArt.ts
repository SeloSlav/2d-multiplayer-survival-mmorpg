import shockPike from './art/faction-arsenal/shock-pike.webp';
import gunblade from './art/faction-arsenal/black-wolf-gunblade.webp';
import flashHammer from './art/faction-arsenal/flash-hammer.webp';
import venomKnife from './art/faction-arsenal/venom-knife.webp';
import acidSprayer from './art/faction-arsenal/acid-sprayer.webp';
import battalionSmg from './art/faction-arsenal/battalion-smg.webp';
import netCannon from './art/faction-arsenal/net-cannon.webp';
import flashRound from './art/faction-arsenal/flash-round.webp';
import acidCapsule from './art/faction-arsenal/acid-capsule.webp';
import mortarShell from './art/faction-arsenal/mortar-shell.webp';
import matchRound from './art/faction-arsenal/battalion-match-round.webp';
import reefNet from './art/faction-arsenal/reef-net.webp';
import decryptor from './art/faction-arsenal/neurochef-decryptor.webp';
import scrubber from './art/faction-arsenal/signal-scrubber.webp';
import fieldRation from './art/faction-arsenal/field-ration-kit.webp';
import hiveRation from './art/faction-arsenal/hive-protein-ration.webp';
import { imageManager } from '../../../utils/renderers/imageManager';

const itemUrls = new Map([
  ['Shock Pike', shockPike], ['Black Wolf Gunblade', gunblade], ['Flash Hammer', flashHammer],
  ['Venom Knife', venomKnife], ['Acid Sprayer', acidSprayer], ['Battalion SMG', battalionSmg],
  ['Net Cannon', netCannon], ['Flash Round', flashRound], ['Acid Capsule', acidCapsule],
  ['Mortar Shell', mortarShell], ['Battalion Match Round', matchRound], ['Reef Net', reefNet],
  ['Neurochef Decryptor', decryptor], ['Signal Scrubber', scrubber],
  ['Field Ration Kit', fieldRation], ['Hive Protein Ration', hiveRation],
]);

export function factionArsenalUrl(name: string) {
  return itemUrls.get(name);
}

export function preloadFactionArsenal() {
  for (const url of itemUrls.values()) imageManager.preloadImage(url);
}
