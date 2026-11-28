// Vorkonfigurierte Sender. `url` ist die bekannte Stream-Adresse; `search` ist der Name im
// Senderverzeichnis radio-browser.info – darüber wird automatisch eine aktuelle Adresse geholt,
// falls ein Sender seine URL ändert oder `url` fehlt.
export const PRESETS = [
  // ---------------------------------------------------------------- Hessen
  { id: 'hr1', group: 'Hessen', name: 'hr1', short: 'hr1', color: '#0067b5', genre: 'Hits der 80er & 90er', url: 'https://dispatcher.rndfnk.com/hr/hr1/live/mp3/high', search: 'hr1' },
  { id: 'hr2', group: 'Hessen', name: 'hr2-kultur', short: 'hr2', color: '#9b2f6c', genre: 'Kultur & Klassik', url: 'https://dispatcher.rndfnk.com/hr/hr2/live/mp3/high', search: 'hr2-kultur' },
  { id: 'hr3', group: 'Hessen', name: 'hr3', short: 'hr3', color: '#e2001a', genre: 'Pop & aktuelle Hits', url: 'https://dispatcher.rndfnk.com/hr/hr3/live/mp3/high', search: 'hr3' },
  { id: 'hr4', group: 'Hessen', name: 'hr4', short: 'hr4', color: '#f39200', genre: 'Schlager & Oldies', url: 'https://dispatcher.rndfnk.com/hr/hr4/live/mp3/high', search: 'hr4' },
  { id: 'hrinfo', group: 'Hessen', name: 'hr-iNFO', short: 'iNFO', color: '#00818a', genre: 'Nachrichten', url: 'https://dispatcher.rndfnk.com/hr/hrinfo/live/mp3/high', search: 'hr-iNFO' },
  { id: 'youfm', group: 'Hessen', name: 'YOU FM', short: 'YOU', color: '#e6007e', genre: 'Junge Hits', url: 'https://dispatcher.rndfnk.com/hr/youfm/live/mp3/high', search: 'YOU FM' },
  { id: 'ffh', group: 'Hessen', name: 'HIT RADIO FFH', short: 'FFH', color: '#e30613', genre: 'Hits für Hessen', url: 'https://mp3.ffh.de/radioffh/hqlivestream.mp3', search: 'Hit Radio FFH' },
  { id: 'planet', group: 'Hessen', name: 'planet radio', short: 'pla', color: '#7b2b8a', genre: 'Dance, Hip-Hop, R&B', url: 'https://mp3.ffh.de/planetradio/hqlivestream.mp3', search: 'planet radio' },
  { id: 'harmony', group: 'Hessen', name: '80er-Radio harmony', short: '80er', color: '#1d3c8f', genre: 'Nur 80er', url: 'https://mp3.ffh.de/harmonyfm/hqlivestream.mp3', search: '80er-Radio harmony' },
  { id: 'bob', group: 'Hessen', name: 'RADIO BOB!', short: 'BOB', color: '#111111', genre: 'Rock', url: 'https://streams.radiobob.de/bob-live/mp3-192/streams.radiobob.de/', search: 'RADIO BOB!' },
  { id: 'antenneffm', group: 'Hessen', name: 'Antenne Frankfurt 95.1', short: 'AF', color: '#00a0e1', genre: 'Lokalradio Frankfurt', url: null, search: 'Antenne Frankfurt' },

  // ---------------------------------------------------------------- Bundesweit
  { id: '1live', group: 'Bundesweit', name: '1LIVE', short: '1L', color: '#ffd200', genre: 'Junge Hits', url: 'https://wdr-1live-live.icecastssl.wdr.de/wdr/1live/live/mp3/128/stream.mp3', search: '1LIVE' },
  { id: 'swr3', group: 'Bundesweit', name: 'SWR3', short: 'SWR3', color: '#ff6900', genre: 'Pop & Comedy', url: 'https://liveradio.swr.de/sw282p3/swr3/play.mp3', search: 'SWR3' },
  { id: 'bayern3', group: 'Bundesweit', name: 'BAYERN 3', short: 'B3', color: '#00a0e6', genre: 'Hits', url: 'https://dispatcher.rndfnk.com/br/br3/live/mp3/mid', search: 'BAYERN 3' },
  { id: 'njoy', group: 'Bundesweit', name: 'N-JOY', short: 'NJ', color: '#e4007d', genre: 'Charts', url: 'https://icecast.ndr.de/ndr/njoy/live/mp3/128/stream.mp3', search: 'N-JOY' },
  { id: 'antennebayern', group: 'Bundesweit', name: 'ANTENNE BAYERN', short: 'AB', color: '#d40c1e', genre: 'Hits', url: 'https://stream.antenne.de/antenne', search: 'ANTENNE BAYERN' },
  { id: 'rockantenne', group: 'Bundesweit', name: 'ROCK ANTENNE', short: 'RA', color: '#222222', genre: 'Rock', url: 'https://stream.rockantenne.de/rockantenne/stream/mp3', search: 'ROCK ANTENNE' },
  { id: 'dlf', group: 'Bundesweit', name: 'Deutschlandfunk', short: 'DLF', color: '#0a3a6e', genre: 'Nachrichten & Wissen', url: 'https://st01.sslstream.dlf.de/dlf/01/128/mp3/stream.mp3', search: 'Deutschlandfunk' },
  { id: 'dlfkultur', group: 'Bundesweit', name: 'Deutschlandfunk Kultur', short: 'Kul', color: '#e2001a', genre: 'Kultur', url: 'https://st02.sslstream.dlf.de/dlf/02/128/mp3/stream.mp3', search: 'Deutschlandfunk Kultur' },
  { id: 'dlfnova', group: 'Bundesweit', name: 'Deutschlandfunk Nova', short: 'Nova', color: '#00a19a', genre: 'Wissen & guter Pop', url: 'https://st03.sslstream.dlf.de/dlf/03/128/mp3/stream.mp3', search: 'Deutschlandfunk Nova' },
  { id: 'bigfm', group: 'Bundesweit', name: 'bigFM', short: 'big', color: '#ec008c', genre: 'Urban & Hits', url: 'https://streams.bigfm.de/bigfm-deutschland-128-mp3', search: 'bigFM Deutschland' },
  { id: 'energy', group: 'Bundesweit', name: 'ENERGY', short: 'NRJ', color: '#e2001a', genre: 'Hit Music Only', url: 'https://frontend.streamonkey.net/energy-deutschland', search: 'ENERGY Deutschland' },
  { id: 'klassik', group: 'Bundesweit', name: 'Klassik Radio', short: 'KR', color: '#8a6d3b', genre: 'Klassik & Filmmusik', url: 'https://stream.klassikradio.de/live/mp3-192/www.klassikradio.de/', search: 'Klassik Radio' },

  // ---------------------------------------------------------------- Modern & Webradio
  { id: 'egofm', group: 'Modern & Web', name: 'egoFM', short: 'ego', color: '#e5007d', genre: 'Indie & Alternative', url: 'https://streams.egofm.de/egoFM-hq', search: 'egoFM' },
  { id: 'fluxfm', group: 'Modern & Web', name: 'FluxFM', short: 'Flux', color: '#ff3c00', genre: 'Indie & Elektro', url: 'https://streams.fluxfm.de/live/mp3-320/audio/', search: 'FluxFM' },
  { id: 'radioeins', group: 'Modern & Web', name: 'radioeins', short: 'r1', color: '#d6001c', genre: 'Musik für Erwachsene', url: 'https://radioeins.de/livemp3', search: 'radioeins' },
  { id: 'sunshine', group: 'Modern & Web', name: 'sunshine live', short: 'SL', color: '#ffcc00', genre: 'Electronic & House', url: 'https://stream.sunshine-live.de/live/mp3-192', search: 'sunshine live' },
  { id: 'bob90s', group: 'Modern & Web', name: 'RADIO BOB! 90er Rock', short: 'B90', color: '#333333', genre: 'Rock der 90er', url: 'https://streams.radiobob.de/bob-90srock/mp3-192/streams.radiobob.de/', search: 'BOBs 90er Rock' },
  { id: 'paradise', group: 'Modern & Web', name: 'Radio Paradise', short: 'RP', color: '#2b7a4b', genre: 'Eklektisch, werbefrei', url: 'https://stream.radioparadise.com/mp3-192', search: 'Radio Paradise Main Mix' },
  { id: 'groovesalad', group: 'Modern & Web', name: 'SomaFM Groove Salad', short: 'GS', color: '#6b8e23', genre: 'Chillout & Downtempo', url: 'https://ice2.somafm.com/groovesalad-128-mp3', search: 'SomaFM Groove Salad' },
];

/** Standardmäßig im Widget durchschaltbar */
export const DEFAULT_FAVORITES = ['hr3', 'ffh', 'youfm', 'bob', 'hr1', 'planet', 'swr3', '1live', 'dlf', 'egofm'];
