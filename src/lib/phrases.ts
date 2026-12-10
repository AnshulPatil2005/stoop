// Doorstep questions in the language a neighbor is most at ease in, for a
// volunteer who doesn't speak it. Formal address (usted), since most people on
// a heat list are older; worded so it doesn't depend on anyone's gender.

export type Language = 'en' | 'es'

export const LANGUAGES: { key: Language; label: string }[] = [
  { key: 'en', label: 'English' },
  { key: 'es', label: 'Spanish (español)' },
]

export type Phrase = { said: string; meaning: string }

type Fill = { me: string | null; place: string | null; number: string }

const SPANISH: { said: string; meaning: string; needsPlace?: boolean }[] = [
  { said: '¿Cómo se siente?', meaning: 'How are you feeling?' },
  { said: '¿Siente mareo, náuseas o dolor de cabeza?', meaning: 'Are you dizzy, sick to your stomach, or have a headache?' },
  { said: '¿Tiene agua fría a la mano?', meaning: 'Do you have cold water within reach?' },
  { said: '¿Le funciona el aire acondicionado?', meaning: 'Is your air conditioning working?' },
  {
    said: '¿Necesita algo? ¿Agua, un ventilador, o que llamemos a alguien de su familia?',
    meaning: 'Do you need anything? Water, a fan, or for us to call someone in your family?',
  },
  {
    said: 'Aquí cerca hay un lugar fresco: {place}. ¿Quiere que le acompañe?',
    meaning: "There's a cool place near here: {place}. Would you like me to go with you?",
    needsPlace: true,
  },
  { said: 'Voy a llamar al {number} para que le ayuden.', meaning: "I'm going to call {number} to get you help." },
  { said: 'Vuelvo más tarde a ver cómo sigue.', meaning: "I'll come back later to see how you're doing." },
]

export function doorstepPhrases(language: Language | null | undefined, fill: Fill): Phrase[] {
  if (language !== 'es') return []
  const greeting = fill.me
    ? { said: `Hola, me llamo ${fill.me}.`, meaning: `Hi, I'm ${fill.me}.` }
    : { said: 'Hola.', meaning: 'Hi.' }
  const put = (text: string) => text.replaceAll('{place}', fill.place ?? '').replaceAll('{number}', fill.number)
  return [
    {
      said: `${greeting.said} Soy de aquí de la cuadra y vine a ver cómo está con este calor.`,
      meaning: `${greeting.meaning} I'm from the block, and I came to see how you're doing in this heat.`,
    },
    ...SPANISH.filter((p) => !p.needsPlace || fill.place).map((p) => ({ said: put(p.said), meaning: put(p.meaning) })),
  ]
}
