import { describe, expect, it } from 'vitest'
import { rankPages, type WikiPage } from './wiki'

const page = (title: string, description: string): WikiPage => ({ key: title.replace(/ /g, '_'), title, description })
const names = (pages: WikiPage[], lang = 'en') => rankPages(pages, lang).map(p => p.name)

describe('rankPages', () => {
  it('drops games and variants, keeps the character first', () => {
    expect(
      names([
        page('Hello Kitty (video game)', '2001 video game'),
        page('Hello Kitty Island Adventure', '2023 video game'),
        page('Sanrio', 'Japanese company'),
        page('Hello Kitty', 'Japanese mascot character created by Sanrio'),
      ]),
    ).toEqual(['Hello Kitty', 'Sanrio'])
  })

  it('prefers "Shrek (character)" over the film and shows it as plain "Shrek"', () => {
    expect(names([page('Shrek', '2001 DreamWorks film'), page('Shrek (character)', 'Fictional ogre'), page('Shrek 2', '2004 film')])).toEqual(['Shrek'])
  })

  it('keeps real people and drops works by their title qualifier', () => {
    expect(
      names([
        page('Sherlock (TV series)', 'British mystery crime drama'),
        page('Sherlock Holmes', 'Fictional character created by Sir Arthur Conan Doyle'),
        page('Frida Kahlo', 'Mexican painter (1907–1954)'),
        page('Sherlock', 'Topics referred to by the same term'),
      ]),
    ).toEqual(['Sherlock Holmes', 'Frida Kahlo'])
  })

  it('a "video game character" is a character, not a game', () => {
    expect(names([page('Mario', 'Nintendo video game character')])).toEqual(['Mario'])
  })

  it('"superhero film" is a film; "DC Comics superhero" is a character', () => {
    expect(
      names([
        page('Batman', 'DC Comics superhero'),
        page('The Batman (film)', '2022 superhero film by Matt Reeves'),
        page('Batman in film', 'Film adaptations of the DC superhero'),
        page('Batman Beyond', 'American animated television series (1999-2001)'),
      ]),
    ).toEqual(['Batman'])
  })

  it('drops list pages and plural work words; unclear results rank after characters', () => {
    const r = rankPages(
      [page('List of Pokémon films', ''), page('Pokémon films', 'Japanese animated films'), page('Naruto, Tokushima', 'City in Shikoku, Japan'), page('Naruto Uzumaki', 'Fictional character')],
      'en',
    )
    expect(r.map(p => [p.name, p.rank])).toEqual([['Naruto Uzumaki', 0], ['Naruto, Tokushima', 1]])
  })

  it('works in Spanish', () => {
    expect(
      names(
        [
          page('Hello Kitty (videojuego)', 'videojuego de 2001'),
          page('Hello Kitty', 'personaje de Sanrio'),
          page('Hello Kitty (serie de televisión)', 'serie de dibujos animados'),
        ],
        'es',
      ),
    ).toEqual(['Hello Kitty'])
  })
})
