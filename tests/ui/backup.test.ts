import { expect, test } from 'vitest';
import { pack, unpack } from '../../src/ui/backup';

const data = { 'kalkuel-v1': '{"mode":"calc"}', 'kalkuel.units': '{"group":"length"}' };
test('hin und zurück, fremde Schlüssel bleiben draußen', () => expect(unpack(pack({ ...data, anderes: '1' }))).toEqual(data));
test.each([['kein JSON', 'hallo'], ['fremde Datei', '{"a":1}'], ['fremder Schlüssel', '{"app":"kalkuel","data":{"x":"1"}}'], ['kaputter Wert', '{"app":"kalkuel","data":{"kalkuel-v1":"{"}}'], ['leer', '{"app":"kalkuel","data":{}}']])(
  '%s wird abgelehnt', (_n, text) => expect(unpack(text)).toBeNull());
