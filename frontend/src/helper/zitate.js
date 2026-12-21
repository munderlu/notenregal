// Bis auf das erste sind alle mit Werk bzw. Fundstelle belegt.
const ZITATE = [
    {
        text: 'Schon ein ganz kleines Lied kann viel Dunkel erhellen.',
        von: 'Franz von Assisi',
    },
    {
        text: 'Wo Musik ist, da kann nichts Böses sein.',
        von: 'Miguel de Cervantes',
    },
    {
        text: 'Musik allein ist die Weltsprache und braucht nicht übersetzt zu werden.',
        von: 'Berthold Auerbach',
    },
    {
        text: 'Musik ist die Aufhebung aller Räumlichkeit.',
        von: 'Friedrich Hegel',
    },
    {
        text: 'Das ist das Wesen der Musik, dass sie die Seele zur Harmonie des Weltalls stimmt.',
        von: 'Pythagoras von Samos',
    },
    {
        text: 'Spiele immer, als hörte dir ein Meister zu.',
        von: 'Robert Schumann',
    },
    {
        text: 'Musik ist das Unsagbare.',
        von: 'Bedrich Smetana',
    },
    {
        text: 'Wo die Sprache aufhört, fänge die Musik an.',
        von: 'E.T.A. Hoffmann',
    },
    {
        text: 'Musik macht das Herz weich. Ganz still und ohne Gewalt macht sie die Tür zur Seele auf.',
        von: 'Sophie Scholl',
    },
    {
        text: 'Es ist nicht erforderlich, Musik zu verstehen. Man bracht sie nur zu genießen.',
        von: 'Leopold Stokowski',
    },
    {
        text: 'Die Instrumentalmusik ist die romantischste aller Künste.',
        von: 'E.T.A. Hoffmann',
    },
    {
        text: 'Musik ist ein Teil des schwingenden Weltalls.',
        von: 'Ferruccio Busoni',
    },
    {
        text: 'Wer die Musik liebt, kann nie ganz unglücklich werden.',
        von: 'Franz Schubert',
    },
    {
        text: 'Ohne Musik wäre das Leben ein Irrtum.',
        von: 'Friedrich Nietzsche',
    },
    {
        text: 'Und wenn der Sorgen Last die Seele drückt, erhebt die Musik sie wieder und entzückt.',
        von: 'Alexander Pope',
    },
    {
        text: 'Im Wesen der Musik liegt es, Freude zu bereiten.',
        von: 'Aristoteles',
    },
];

// Gibt das Zitat für den heutigen Tag zurück.
// Gleiches Datum → gleiches Zitat; um Mitternacht (Ortszeit) kommt das nächste.
export function zitatDesTages(datum = new Date()) {
    const tag = Math.floor(
        Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()) / 86_400_000
    );
    return ZITATE[tag % ZITATE.length];
}
