/** Whole costumes with a second pose for celebrations. */
export const BOBEK_COLLECTION = [
  { slug: 'costume-city', name: 'Miejski Bobek', tier: 'rare', price: 900 },
  { slug: 'costume-student', name: 'Student', tier: 'rare', price: 900 },
  { slug: 'costume-fan', name: 'Kibic', tier: 'rare', price: 900 },
  { slug: 'costume-tourist', name: 'Turysta', tier: 'rare', price: 1000 },
  { slug: 'costume-raincoat', name: 'Deszczowy dzień', tier: 'rare', price: 1100 },
  { slug: 'costume-skater', name: 'Skateboardzista', tier: 'rare', price: 1100 },
  { slug: 'costume-krakow', name: 'Krakowiak', tier: 'epic', price: 2000 },
  { slug: 'costume-highlander', name: 'Góral', tier: 'epic', price: 2000 },
  { slug: 'costume-detective', name: 'Detektyw', tier: 'epic', price: 2200 },
  { slug: 'costume-astronomer', name: 'Astronom', tier: 'epic', price: 2200 },
  { slug: 'costume-pianist', name: 'Pianista', tier: 'epic', price: 2400 },
  { slug: 'costume-captain', name: 'Kapitan Bałtyku', tier: 'epic', price: 2600 },
  { slug: 'costume-king', name: 'Król Wawelu', tier: 'legendary', price: 4800 },
  { slug: 'costume-dragon', name: 'Smok Wawelski', tier: 'legendary', price: 5000 },
  { slug: 'costume-hussar', name: 'Husarz', tier: 'legendary', price: 4200 },
  { slug: 'costume-wizard', name: 'Pan Twardowski', tier: 'legendary', price: 4000 },
  { slug: 'costume-amber', name: 'Strażnik Bursztynu', tier: 'legendary', price: 4500 },
  { slug: 'costume-eagle', name: 'Orzeł Biały', tier: 'legendary', price: 4500 },
] as const;

export const collectionTier = (slug: string) => BOBEK_COLLECTION.find((item) => item.slug === slug)?.tier;
