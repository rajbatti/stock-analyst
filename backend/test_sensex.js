const angelOne = require('./services/angelOne');

(async () => {
  const instruments = await angelOne.fetchInstruments();
  const sensex = instruments.filter(i => (i.name && i.name.toLowerCase().includes('sensex')) || (i.symbol && i.symbol.toLowerCase().includes('sensex')));
  console.log("Found matches:", sensex.filter(i => i.exch_seg === 'BSE').slice(0, 10));
})();
