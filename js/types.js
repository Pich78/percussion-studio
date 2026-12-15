export const InstrumentName = Object.freeze({
    // Batá
    Iya: 'Iya',
    Itotele: 'Itotele',
    Okonkolo: 'Okonkolo',

    // Rumba / Generic
    Quinto: 'Quinto',
    Conga: 'Conga',
    CongaAlta: 'Conga alta',
    Tumbadora: 'Tumbadora',

    // Small Percussion
    Clave: 'Clave',
    Cata: 'Cata', // Guagua
    Guataca: 'Guataca',
    Campana: 'Campana',

    // Shakers
    Chekere: 'Chekere',
    Maraca: 'Maraca',

    // Others
    Timbales: 'Timbales',
    Bongo: 'Bongo'
});

export const StrokeType = Object.freeze({
    None: ' ',
    Open: 'O',
    Presionado: 'P',
    Slap: 'S',
    Mordito: 'R',
    HalfMordito: 'H',
    Bass: 'B',
    Dedo: 'D',
    Muff: 'M'
});

export const DynamicType = Object.freeze({
    Ghost: 'g',
    Soft: 's',
    Normal: '-',
    Loud: 'l',
    Accent: 'a'
});

export const PlayMode = Object.freeze({
    Loop: 'loop',
    Once: 'once',
    Adlib: 'adlib'
});

// TimeSignature type is just a string '4/4' | '6/8' | '12/8' in JS