import type { BOBEK_COLLECTION } from '@polski-go/shared';

type Costume = (typeof BOBEK_COLLECTION)[number]['slug'] extends `costume-${infer Id}` ? Id : never;
type Point = [x: number, y: number];
type Eye = [x: number, y: number, width: number, height: number];

export interface Joints {
  neck: Point;
  elbow: Point;
  eyes: [Eye, Eye];
  head: string;
  forearm: string;
  // Limit travel around wings, tall hats or armour.
  turn?: number;
  reach?: number;
}

// Coordinates in a 512 × 512 square, including the transparent margin. The
// lower head contour follows the collar, leaving held items on the trunk.
// Each forearm contour crosses the sleeve at the elbow, never at the fingers.
export const joints: Record<Costume | 'mikolaj' | 'wave' | 'hoodie', Joints> = {
  mikolaj: {
    neck: [311, 261], elbow: [419, 305], eyes: [[259, 175.5, 55, 56], [356.5, 167, 50, 53]],
    head: 'M0 0H512V198L431 212L409 238Q380 263 330 275L295 277Q233 257 184 257L161 278H0Z',
    forearm: 'M425 204L408 237L386 273Q395 314 442 329L490 300V204Z',
    turn: .72, reach: .63,
  },
  hoodie: {
    neck: [289, 261], elbow: [426, 290], eyes: [[260.5, 175.5, 54, 56], [357, 166, 49, 53]],
    head: 'M0 0H512V186L440 204L414 233L385 256Q346 282 297 277L197 263H0Z',
    forearm: 'M440 204L414 233L404 262L392 285Q421 326 460 303L500 260V204Z',
  },
  wave: {
    neck: [279, 239], elbow: [419, 245], eyes: [[245.5, 158, 52, 55], [340, 140, 49, 53]],
    head: 'M0 0H512V140L430 157L407 188L391 211L374 220L359 231Q322 256 248 246L187 237Q142 222 162 163L120 122H0Z',
    forearm: 'M426 160L404 190L396 210L385 236Q411 282 455 264L511 200V160Z',
  },
  city: {
    neck: [277, 206], elbow: [386, 249], eyes: [[244.5, 127.5, 44, 44], [323, 121, 41, 43]],
    head: 'M0 0H512V142L402 151L385 175L370 190L358 198L323 211L294 230Q261 206 185 200H0Z',
    forearm: 'M405 151L385 175L370 190L349 230Q365 266 414 255L475 226V149Z',
  },
  student: {
    neck: [275, 211], elbow: [388, 244], eyes: [[245, 128, 43, 43], [324.5, 122, 40, 41]],
    head: 'M0 0H512V146L409 152L381 180L357 201L334 210L299 224L228 213L189 203H0Z',
    forearm: 'M410 152L381 180L369 194L349 231Q372 270 414 258L466 236V150Z',
  },
  fan: {
    neck: [275, 207], elbow: [383, 251], eyes: [[244, 127.5, 45, 44], [322.5, 121, 42, 43]],
    head: 'M0 0H512V141L402 157L381 180L366 195L342 202Q297 232 190 202H0Z',
    forearm: 'M402 157L381 180L366 195L347 237Q365 268 407 268L468 222V157Z',
  },
  tourist: {
    neck: [277, 215], elbow: [389, 254], eyes: [[246.5, 136, 42, 43], [323.5, 131, 40, 41]],
    head: 'M0 0H512V142L407 157L385 180L372 191L350 210L306 225L276 226L210 211L184 202L160 186H0Z',
    forearm: 'M407 157L385 180L372 191L362 228L364 247Q381 270 408 268L475 220V157Z',
  },
  raincoat: {
    neck: [284, 222], elbow: [387, 259], eyes: [[244, 137, 43, 43], [321, 130, 41, 41]],
    head: 'M0 0H512V151L409 164L393 186L370 210L345 213L294 237Q257 209 186 209L141 190H0Z',
    forearm: 'M409 164L393 186L370 210L345 213L348 243Q366 275 417 266L455 205V163Z',
    turn: .65,
  },
  skater: {
    neck: [274, 218], elbow: [383, 248], eyes: [[244, 139, 43, 43], [320.5, 132, 40, 41]],
    head: 'M0 0H512V155L403 164L375 188L358 204L322 216L296 229Q257 209 182 207H0Z',
    forearm: 'M403 164L375 188L365 208L350 245Q374 269 414 255L455 201V164Z',
  },
  krakow: {
    neck: [280, 234], elbow: [383, 270], eyes: [[249, 169.5, 41, 40], [322, 164, 39, 39]],
    head: 'M0 0H512V172L405 183L376 211L355 232L294 248L218 239L197 230H0Z',
    forearm: 'M405 183L376 211L364 226L344 256Q364 284 406 279L460 233V183Z',
  },
  highlander: {
    neck: [277, 232], elbow: [389, 266], eyes: [[247, 160.5, 43, 42], [322.5, 154, 40, 41]],
    head: 'M0 0H512V172L395 185L374 211L353 225L313 236L291 248Q235 223 178 228H0Z',
    forearm: 'M395 185L374 211L352 259Q371 282 415 277L470 220V182Z',
  },
  detective: {
    neck: [277, 235], elbow: [382, 271], eyes: [[246, 169, 43, 41], [321, 162.5, 39, 40]],
    head: 'M0 0H512V178L403 189L379 211L357 230L298 248L261 245Q229 211 207 239L175 230H0Z',
    forearm: 'M403 189L379 211L366 230L342 260Q372 290 407 277L454 238V189Z',
  },
  astronomer: {
    neck: [286, 234], elbow: [393, 264], eyes: [[251, 161, 43, 41], [326, 155.5, 39, 40]],
    head: 'M0 0H512V172L399 183L376 210L350 231L319 243L212 233L180 212L145 176H0Z',
    forearm: 'M399 183L376 210L368 231L350 260Q385 285 417 276L470 224V183Z',
  },
  pianist: {
    neck: [279, 208], elbow: [399, 255], eyes: [[240, 136, 47, 45], [322, 129.5, 43, 42]],
    head: 'M0 0H512V140L417 153L384 181L365 200L342 210L294 225L249 211L252 204L212 199L188 205H0Z',
    forearm: 'M417 153L384 181L370 210L351 248Q387 276 420 268L465 211V153Z',
  },
  captain: {
    neck: [278, 235], elbow: [382, 269], eyes: [[243.5, 164.5, 42, 42], [318, 158.5, 39, 40]],
    head: 'M0 0H512V166L404 175L370 211L347 231L291 246L254 241Q222 208 200 232L150 234H0Z',
    forearm: 'M404 175L370 211L342 264Q367 286 408 275L460 238V175Z',
  },
  king: {
    neck: [272, 245], elbow: [374, 272], eyes: [[235.5, 179.5, 40, 40], [306, 173, 37, 39]],
    head: 'M0 0H512V180L387 190L365 218L346 236L302 251L221 246L217 234L177 221H0Z',
    forearm: 'M387 190L365 218L346 236L348 250L352 276Q373 293 401 273L458 235V190Z',
    turn: .75, reach: .8,
  },
  dragon: {
    neck: [292, 247], elbow: [395, 270], eyes: [[262, 171, 41, 41], [333.5, 164.5, 38, 40]],
    head: 'M0 0H512V165L412 180L395 210L375 235L346 244L312 264L222 247L189 227H0Z',
    forearm: 'M412 180L395 210L375 235L356 267Q384 288 422 277L475 239V180Z',
    turn: .72,
  },
  hussar: {
    neck: [287, 254], elbow: [389, 279], eyes: [[257, 185, 39, 39], [324.5, 178, 36, 37]],
    head: 'M145 0H512V181L414 190L385 220L367 240Q349 261 301 263L255 257Q215 236 186 250L169 216L179 155L178 104Z',
    forearm: 'M414 190L385 220L369 245L351 274Q376 298 409 286L473 244V190Z',
    turn: .5, reach: .77,
  },
  wizard: {
    neck: [289, 238], elbow: [389, 264], eyes: [[255.5, 165.5, 40, 40], [325.5, 159, 38, 39]],
    head: 'M0 0H512V169L403 177L380 209L361 230L340 234L307 251Q250 227 196 231L184 247L138 243H0Z',
    forearm: 'M403 177L380 209L361 230L373 276Q395 288 412 266L475 226V177Z',
    turn: .76, reach: .78,
  },
  amber: {
    neck: [279, 226], elbow: [387, 263], eyes: [[244.5, 154.5, 42, 42], [318, 148.5, 39, 40]],
    head: 'M0 0H512V118L376 142L372 191L347 219L318 236L277 239L222 216L184 199L166 163L160 129H0Z',
    forearm: 'M367 233Q370 203 385 201Q413 188 426 218L416 257Q393 282 365 250Z',
    turn: .47, reach: .44,
  },
  eagle: {
    neck: [278, 222], elbow: [385, 259], eyes: [[244.5, 154.5, 42, 42], [318, 147.5, 39, 40]],
    head: 'M0 0H512V136L377 158Q383 198 345 219L301 244L267 239L223 221L190 218Q156 198 165 149H0Z',
    forearm: 'M366 237L375 209Q389 177 417 208Q434 222 413 246L401 267Q384 283 370 267Z',
    turn: .73, reach: .5,
  },
};
