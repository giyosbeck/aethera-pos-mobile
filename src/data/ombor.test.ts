import { toCountRequest } from './ombor';

describe('«Sanash (hozir bor)»', () => {
  it('sends what is there now in thousandths, decimal comma or point, with the note only when typed', () => {
    expect(toCountRequest('12,5', '')).toEqual({ qty_milli: 12_500 });
    expect(toCountRequest('0.250', ' Ertalab ')).toEqual({ qty_milli: 250, note: 'Ertalab' });
  });

  it('«0» is a real count (the shelf is empty), unlike a purchase amount', () => {
    expect(toCountRequest('0', '')).toEqual({ qty_milli: 0 });
  });

  it('refuses what the kassa would refuse: empty, negative, words, four decimals', () => {
    for (const bad of ['', '-1', 'besh', '1,2345']) expect(toCountRequest(bad, '')).toBeNull();
  });
});
