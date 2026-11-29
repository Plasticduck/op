// Names on the company leaderboard (engine/names.ts) against the database's own rules.
//   - every list, the digit readings, 1488 and the pictures are read out of
//     supabase/migrations/0261_maxx_scores_review.sql (maxx_name_ok) and the character check out of
//     0260 (the table's check), and must be exactly the game's: the game says PLEASE PICK ANOTHER NAME
//     before sending, so the two must never disagree
//   - real first names and surnames common in Texas and New Mexico (English, Hispanic, Navajo and
//     Pueblo, Vietnamese, Indian, Japanese, Chinese, Korean, Filipino, Arabic, African) pass, alone, as
//     FIRST L. and as FIRST LAST where that fits in 12, the ones 0260 refused among them
//   - words nobody wants on a board in the office fail, however they are spelled, spaced or joined
//   - the real names the rules still refuse are listed, so a change to them is a decision
//   node scripts/maxx/tests/names.mjs [--only <text>]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { suite } from '../lib/testkit.mjs'
import { REPO } from '../paths.mjs'

const t = await suite('names')
const names = await t.loadModule('engine/names.ts')
const { NAME_CHARS, NAME_MAX } = t.contract
const { cleanName, nameOk, nameChar, HARD, SOFT, EDGE, WHOLE, ALLOW, ALLOW_PAIRS, DIGIT_READINGS, REFUSED_NUMBER, DRAWINGS, NAME_SHAPE } = names

const read = (file) => readFileSync(path.join(REPO, 'supabase', 'migrations', file), 'utf8')
const RULES = read('0261_maxx_scores_review.sql')
const TABLE = read('0260_maxx_scores.sql')

/** The one match of `re` in `sql`, or a failure that says what was looked for. */
function one(sql, re, what) {
  const m = re.exec(sql)
  t.ok(m, `the migration no longer has ${what} where this test looks (${re})`)
  return m
}
const sqlString = (s) => s.replace(/''/g, "'")
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
/** The strings of `name text[] := array[...]` in maxx_name_ok. */
function sqlArray(name) {
  const body = one(RULES, new RegExp(`\\b${name}\\s+text\\[\\]\\s*:=\\s*array\\[([\\s\\S]*?)\\];`, 'i'), `the array ${name}`)[1]
  return [...body.matchAll(/'((?:[^']|'')*)'/g)].map((m) => sqlString(m[1]))
}

t.test('the word lists are exactly the migration’s', () => {
  for (const [name, list] of [['hard', HARD], ['soft', SOFT], ['edge', EDGE], ['whole', WHOLE], ['allow', ALLOW], ['allow_pairs', ALLOW_PAIRS]]) {
    const sql = sqlArray(name)
    t.ok(sql.length >= 2, `the ${name} array read`)
    t.ok(same(sql, list), `${name} differs from the migration: only in SQL ${JSON.stringify(sql.filter((w) => !list.includes(w)))}, only in the game ${JSON.stringify(list.filter((w) => !sql.includes(w)))}`)
    t.eq(new Set(list).size, list.length, `no word twice in ${name}`)
  }
  const all = [...HARD, ...SOFT, ...EDGE, ...WHOLE]
  t.eq(new Set(all).size, all.length, 'no word in two tiers')
})

t.test('the digit readings, 1488, the pictures and the character check are the migrations’', () => {
  t.ok(same(sqlArray('reading_from'), DIGIT_READINGS.map(([from]) => from)) && JSON.stringify(sqlArray('reading_from')) === JSON.stringify(DIGIT_READINGS.map(([from]) => from)), 'the digits of each reading')
  t.ok(JSON.stringify(sqlArray('reading_to')) === JSON.stringify(DIGIT_READINGS.map(([, to]) => to)), 'the letters they read as, reading by reading')
  t.eq(one(RULES, /regexp_replace\(up,\s*'\[\^0-9\]',\s*'',\s*'g'\)\s*~\s*'(\d+)'/i, 'the number rule')[1], REFUSED_NUMBER, 'the refused number, among the digits')
  const pictures = [...RULES.matchAll(/up\s*~\s*'(\^(?:[^']|'')*\$)'/gi)].map((m) => sqlString(m[1]))
  t.ok(same(pictures, DRAWINGS.map((r) => r.source)), `the pictures: SQL ${JSON.stringify(pictures)}, game ${JSON.stringify(DRAWINGS.map((r) => r.source))}`)
  t.eq(sqlString(one(TABLE, /name\s*~\s*'(\^[^\n]*?\$)'/i, "the table's name check")[1]), NAME_SHAPE.source, "the table's character check")
  t.ok(/name\s*!~\s*'  '/.test(TABLE), 'the table refuses doubled spaces (and so does the game)')
  t.eq(NAME_SHAPE.source.includes(`{0,${NAME_MAX - 2}}`), true, 'NAME_MAX matches the check')
  // Every character the check allows is a NAME_CHAR, and the other way round.
  for (const c of NAME_CHARS) t.ok(c === ' ' ? NAME_SHAPE.test('A A') : NAME_SHAPE.test(c), `the check takes ${JSON.stringify(c)}`)
})

/* Real names. Every one of these must be taken. */

const FIRST = [
  // English
  'JAMES', 'JOHN', 'ROBERT', 'MICHAEL', 'WILLIAM', 'DAVID', 'RICHARD', 'JOSEPH', 'CHARLES', 'THOMAS', 'CHRISTOPHER', 'DANIEL',
  'MATTHEW', 'ANTHONY', 'MARK', 'DONALD', 'STEVEN', 'PAUL', 'ANDREW', 'JOSHUA', 'KENNETH', 'KEVIN', 'BRIAN', 'GEORGE',
  'TIMOTHY', 'RONALD', 'JASON', 'JEFFREY', 'RYAN', 'JACOB', 'GARY', 'NICHOLAS', 'ERIC', 'JONATHAN', 'STEPHEN', 'LARRY',
  'JUSTIN', 'SCOTT', 'BRANDON', 'BENJAMIN', 'SAMUEL', 'GREGORY', 'FRANK', 'RAYMOND', 'PATRICK', 'JACK', 'DENNIS', 'JERRY',
  'TYLER', 'AARON', 'HENRY', 'DOUGLAS', 'PETER', 'ZACHARY', 'KYLE', 'WALTER', 'ETHAN', 'JEREMY', 'HAROLD', 'KEITH',
  'CHRISTIAN', 'ROGER', 'NOAH', 'GERALD', 'CARL', 'TERRY', 'SEAN', 'AUSTIN', 'ARTHUR', 'LAWRENCE', 'JESSE', 'DYLAN',
  'BRYAN', 'JOE', 'BILLY', 'BRUCE', 'ALBERT', 'WILLIE', 'GABRIEL', 'LOGAN', 'ALAN', 'WAYNE', 'ROY', 'RALPH', 'RANDY',
  'EUGENE', 'VINCENT', 'RUSSELL', 'ELIJAH', 'BOBBY', 'PHILIP', 'JOHNNY', 'TRAVIS', 'CODY', 'DUSTY', 'COLT', 'WYATT',
  'CASH', 'TATE', 'BUBBA', 'HUNTER', 'SHELBY', 'DALLAS', 'MARY', 'PATRICIA', 'JENNIFER', 'LINDA', 'ELIZABETH', 'BARBARA',
  'SUSAN', 'JESSICA', 'SARAH', 'KAREN', 'LISA', 'NANCY', 'BETTY', 'SANDRA', 'MARGARET', 'ASHLEY', 'KIMBERLY', 'EMILY',
  'DONNA', 'MICHELLE', 'CAROL', 'AMANDA', 'MELISSA', 'DEBORAH', 'STEPHANIE', 'DOROTHY', 'REBECCA', 'SHARON', 'LAURA',
  'CYNTHIA', 'AMY', 'KATHLEEN', 'ANGELA', 'SHIRLEY', 'BRENDA', 'EMMA', 'ANNA', 'PAMELA', 'NICOLE', 'SAMANTHA', 'KATHERINE',
  'CHRISTINE', 'HELEN', 'DEBRA', 'RACHEL', 'CAROLYN', 'JANET', 'CATHERINE', 'HEATHER', 'DIANE', 'OLIVIA', 'JULIE', 'JOYCE',
  'VICTORIA', 'RUTH', 'VIRGINIA', 'LAUREN', 'KELLY', 'CHRISTINA', 'JOAN', 'EVELYN', 'JUDITH', 'ANDREA', 'HANNAH', 'MEGAN',
  'CHERYL', 'JACQUELINE', 'MARTHA', 'MADISON', 'TERESA', 'GLORIA', 'SARA', 'JANICE', 'ANN', 'KATHRYN', 'ABIGAIL', 'SOPHIA',
  'FRANCES', 'JEAN', 'ALICE', 'JUDY', 'ISABELLA', 'JULIA', 'GRACE', 'AMBER', 'DENISE', 'DANIELLE', 'MARILYN', 'BEVERLY',
  'CHARLOTTE', 'NATALIE', 'THERESA', 'DIANA', 'BRITTANY', 'DORIS', 'KAYLA', 'ALEXIS', 'LORI', 'TINA', 'TAMMY', 'BRANDI',
  'BOBBIE JO', 'BILLY BOB', 'MARY BETH', 'JO ANN', 'FRED', 'VINCE', 'JOSH', 'ROWAN', 'EWAN', 'KIP', 'CHIP', 'RUSS', 'ADIL',
  'PEPE', 'LUPE', 'HOPE', 'MEMO', 'DOT', 'REED', 'ASH', 'CHRIS',
  // Hispanic
  'JOSE', 'JUAN', 'LUIS', 'CARLOS', 'JESUS', 'MIGUEL', 'FRANCISCO', 'ALEJANDRO', 'ANTONIO', 'JORGE', 'RICARDO', 'EDUARDO',
  'FERNANDO', 'JAVIER', 'ROBERTO', 'RAUL', 'ARTURO', 'SANTIAGO', 'MATEO', 'DIEGO', 'ADRIAN', 'IGNACIO', 'NACHO', 'CHUY',
  'PACO', 'RAFAEL', 'ENRIQUE', 'GILBERTO', 'HECTOR', 'OSCAR', 'ARMANDO', 'RUBEN', 'ALFREDO', 'JOAQUIN', 'EMILIANO',
  'MARIA', 'GUADALUPE', 'ROSA', 'ANA', 'JUANA', 'VERONICA', 'ALEJANDRA', 'DAISY', 'YESENIA', 'MARISOL', 'ESMERALDA',
  'XOCHITL', 'ITZEL', 'LUPITA', 'CONCEPCION', 'SOCORRO', 'REFUGIO', 'PILAR', 'ARACELI', 'NAYELI', 'JIMENA', 'XIMENA',
  'ASUNCION', 'MARIA JOSE', 'LUZ', 'CONSUELO', 'DOLORES', 'ROCIO', 'YOLANDA', 'BEATRIZ', 'GRACIELA', 'MARICELA', 'MARI',
  // Vietnamese
  'MINH', 'LINH', 'TUAN', 'HUONG', 'THUY', 'DUNG', 'PHUC', 'BICH', 'PHUONG', 'KHANH', 'QUANG', 'VINH', 'HIEU', 'LOAN',
  'HOA', 'LAN', 'THAO', 'TRINH', 'DUC', 'HOANG', 'THANH', 'NGOC', 'HAI', 'LONG', 'HUNG', 'TAM', 'VY', 'MAI', 'ANH',
  // Indian (HARSHIT and its like hold a word; 0260 refused them)
  'PRIYA', 'ANJALI', 'ARJUN', 'RAHUL', 'VIKRAM', 'DEEPA', 'SUNITA', 'RAJESH', 'SANJAY', 'AMIT', 'NEHA', 'POOJA', 'KAVYA',
  'ADITYA', 'ROHAN', 'ANIKA', 'AARAV', 'VIVEK', 'SURESH', 'RAMESH', 'LAKSHMI', 'MEERA', 'DIVYA', 'KIRAN', 'ARUN',
  'MANISH', 'NIKHIL', 'SHREYA', 'TANVI', 'PRAKASH', 'VENKAT', 'ANUSHA', 'ASHWIN', 'ASHISH', 'SHASHANK', 'PRIYANKA',
  'RISHI', 'SAKSHI', 'SHASHI', 'HARSHIT', 'HARSHITA', 'AKSHIT', 'AKSHITA', 'ISHITA', 'KSHITIJ', 'VARSHITA', 'DARSHIT',
  'DARSHITA', 'NISHITA',
  // Japanese
  'HIROSHI', 'TAKESHI', 'YOSHI', 'TOSHI', 'YOSHITAKA', 'YOSHITO', 'KENJI', 'YUKI',
  // Chinese, Korean, Filipino, Arabic, African
  'WEI', 'JING', 'XIAO', 'MEI', 'JUN', 'HAO', 'MIN JUN', 'JI WOO', 'SEO YEON', 'HYUN', 'CHING', 'JOCELYN', 'MARICEL', 'JOMAR',
  'ROWENA', 'MOHAMMED', 'AHMED', 'ALI', 'HASSAN', 'IBRAHIM', 'YOUSEF', 'KHALIL', 'FATIMA', 'AISHA', 'OMAR', 'NGOZI',
  'CHIDI', 'OLUWASEUN', 'ABIOLA', 'KWAME', 'AMARA', 'TESFAYE', 'ABEBE',
]

const LAST = [
  // English, the Texas names that look like trouble to a careless filter included
  'SMITH', 'JOHNSON', 'WILLIAMS', 'BROWN', 'JONES', 'MILLER', 'DAVIS', 'WILSON', 'ANDERSON', 'TAYLOR', 'THOMAS', 'MOORE',
  'JACKSON', 'MARTIN', 'LEE', 'THOMPSON', 'WHITE', 'HARRIS', 'CLARK', 'LEWIS', 'ROBINSON', 'WALKER', 'YOUNG', 'ALLEN',
  'KING', 'WRIGHT', 'SCOTT', 'HILL', 'GREEN', 'ADAMS', 'BAKER', 'NELSON', 'CARTER', 'MITCHELL', 'ROBERTS', 'TURNER',
  'PHILLIPS', 'CAMPBELL', 'PARKER', 'EVANS', 'EDWARDS', 'COLLINS', 'STEWART', 'MORRIS', 'MURPHY', 'COOK', 'ROGERS',
  'MORGAN', 'COOPER', 'PETERSON', 'REED', 'BAILEY', 'BELL', 'KELLY', 'HOWARD', 'WARD', 'COX', 'RICHARDSON', 'WOOD',
  'WATSON', 'BROOKS', 'BENNETT', 'GRAY', 'HUGHES', 'PRICE', 'SANDERS', 'MYERS', 'ROSS', 'FOSTER', 'POWELL', 'JENKINS',
  'PERRY', 'RUSSELL', 'SULLIVAN', 'FISHER', 'HENDERSON', 'COLEMAN', 'SIMMONS', 'PATTERSON', 'REYNOLDS', 'HAMILTON',
  'GRAHAM', 'WALLACE', 'COLE', 'HAYES', 'BRYANT', 'ELLIS', 'STEVENS', 'MURRAY', 'FORD', 'MARSHALL', 'OWENS', 'MCDONALD',
  'HARRISON', 'GIBSON', 'MCCOY', "O'BRIEN", "O'NEAL", 'MCKINNEY', 'HANCOCK', 'SEXTON', 'CASSIDY', 'MASSEY', 'BASS',
  'GLASSCOCK', 'COCKRELL', 'DICKENS', 'DICKERSON', 'DICKSON', 'TITTLE', 'SPICER', 'COONS', 'PRICKETT', 'HOMAN', 'CRAPO',
  'ST. JOHN', 'SMITH-JONES', 'LUTHER', 'LUTZ', 'HITT', 'HITE', 'HITCH', 'SKINNER', 'STONE', 'CONNOR', 'LESTER', 'DOYLE',
  'HEADLEY', 'LONG', 'VAN DYKE',
  // Hispanic, New Mexico's old families among them
  'GARCIA', 'MARTINEZ', 'HERNANDEZ', 'LOPEZ', 'GONZALEZ', 'RODRIGUEZ', 'PEREZ', 'SANCHEZ', 'RAMIREZ', 'TORRES', 'FLORES',
  'RIVERA', 'GOMEZ', 'DIAZ', 'REYES', 'MORALES', 'CRUZ', 'ORTIZ', 'GUTIERREZ', 'CHAVEZ', 'RAMOS', 'RUIZ', 'ALVAREZ',
  'MENDOZA', 'CASTILLO', 'JIMENEZ', 'MORENO', 'ROMERO', 'HERRERA', 'MEDINA', 'AGUILAR', 'VARGAS', 'GUZMAN', 'SALAZAR',
  'SOTO', 'DELGADO', 'VALDEZ', 'CONTRERAS', 'SANDOVAL', 'LUNA', 'ORTEGA', 'DOMINGUEZ', 'VASQUEZ', 'CABRERA', 'ESPINOZA',
  'PADILLA', 'MONTOYA', 'TRUJILLO', 'BACA', 'LUCERO', 'GALLEGOS', 'MARQUEZ', 'ARCHULETA', 'MAESTAS', 'ROYBAL', 'MONDRAGON',
  'APODACA', 'TAFOYA', 'QUINTANA', 'SISNEROS', 'ULIBARRI', 'VIGIL', 'GURULE', 'CORDOVA', 'SERNA', 'GARZA', 'CANTU',
  'TREVINO', 'SALINAS', 'VILLARREAL', 'ZAMORA', 'OCHOA', 'ESPARZA', 'DE LA CRUZ', 'DE LEON', 'SAENZ', 'DE LA GARZA',
  'ORNELAS', 'DEL NEGRO',
  // Navajo and Pueblo
  'BEGAY', 'YAZZIE', 'TSOSIE', 'BENALLY', 'NEZ', 'CHEE', 'TSO', 'ATCITTY', 'BEGAYE', 'BITSUI', 'CLAH', 'MANUELITO',
  'LOVATO', 'CHINANA', 'PECOS', 'TOYA', 'NARANJO', 'SHORTY', 'YELLOWHAIR',
  // Vietnamese
  'NGUYEN', 'TRAN', 'PHAM', 'LE', 'HUYNH', 'VO', 'DANG', 'BUI', 'DO', 'HO', 'NGO', 'DUONG', 'LY', 'TRUONG', 'VU',
  // Indian
  'PATEL', 'SHAH', 'SINGH', 'KUMAR', 'SHARMA', 'GUPTA', 'REDDY', 'RAO', 'IYER', 'DESAI', 'MEHTA', 'JOSHI', 'NAIR',
  'CHANDRA', 'BHAKTA', 'KAUR', 'CHOPRA', 'MALHOTRA', 'AGGARWAL', 'WANKHEDE',
  // Japanese (they hold SHIT; 0260 refused them)
  'ITO', 'NISHI', 'NISHIDA', 'TANAKA', 'YAMASHITA', 'KINOSHITA', 'MATSUSHITA', 'MORISHITA', 'TAKESHITA',
  // Chinese, Korean, Filipino, Arabic, African
  'WANG', 'LI', 'ZHANG', 'LIU', 'CHEN', 'YANG', 'HUANG', 'ZHAO', 'WU', 'ZHOU', 'XU', 'SUN', 'MA', 'ZHU', 'HU', 'GUO',
  'LIN', 'KIM', 'PARK', 'CHOI', 'JUNG', 'KANG', 'CHO', 'YOON', 'JANG', 'LIM', 'ONG', 'SANTOS', 'BAUTISTA', 'OCAMPO',
  'DELA CRUZ', 'VILLANUEVA', 'AQUINO', 'HADDAD', 'KHAN', 'NASSER', 'SALEH', 'ISSA', 'OKAFOR', 'OKONKWO', 'ADEYEMI',
  'MENSAH', 'OWUSU', 'HAILE',
]

t.test(`real names pass alone (${FIRST.length} first names, ${LAST.length} surnames)`, () => {
  t.ok(FIRST.length + LAST.length >= 450, 'a few hundred names')
  const refused = [...FIRST, ...LAST].filter((n) => !nameOk(n))
  t.ok(!refused.length, `refused: ${JSON.stringify(refused)}`)
  const unclean = [...FIRST, ...LAST].filter((n) => cleanName(n) !== n)
  t.ok(!unclean.length, `already clean names changed by cleanName: ${JSON.stringify(unclean)}`)
})

t.test('real names pass as FIRST L. and as FIRST LAST', () => {
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const tried = []
  for (let i = 0; i < FIRST.length; i++) {
    const f = FIRST[i]
    if (f.length <= NAME_MAX - 3) tried.push(`${f} ${ABC[(i * 7) % 26]}.`)
    for (const k of [i, i * 3 + 1, i * 5 + 2]) {
      const full = `${f} ${LAST[k % LAST.length]}`
      if (full.length <= NAME_MAX) tried.push(full)
    }
  }
  // Pairs whose letters run together hold a word; 0260 refused every one of them.
  const held = ['JAMES LUTHER', 'JAMES LUTZ', 'CHRIS LUTZ', 'JAMES HITE', 'CHRIS HITT', 'RUSS HITCH', 'ROWAN KING', 'ROWAN KIM',
    'EWAN KING', 'PHILIP ISSA', 'KIP ORNELAS', 'CHIP ORNELAS', 'JOSH ITO', 'RISHI TAYLOR', 'RISHI TRAN', 'RISHI ITO',
    'ROWAN K.', 'EWAN K.', 'RISHI T.', 'HIROSHI T.', 'TAKESHI T.', 'YOSHI T.', 'SAKSHI T.', 'SHASHI T.', 'HARSHIT A.',
    'LAURA HOWARD', 'DEBRA HOWARD', 'MEERA HOWARD', 'AMY DICKSON', 'FRED SKINNER', 'REED SKINNER', 'JOSH LONG',
    'VINCE STONE', 'MARI CONNOR', 'CHING ONG', 'CHING ADAMS', 'ADIL DOYLE', 'PEPE NISHI', 'LUPE NISHIDA', 'HOPE NISHI',
    'MEMO LESTER', 'DOT HEADLEY', 'JACK ASSAD']
  tried.push(...held)
  t.ok(tried.length > 350, `${tried.length} pairs tried`)
  const refused = tried.filter((n) => !nameOk(n))
  t.ok(!refused.length, `refused: ${JSON.stringify(refused)}`)
})

// What the rules still refuse that is someone's name, and why. Changing any of these is a decision
// for the client, not a fix: an allowed word is also a way to put the word it holds on the board.
const KNOWN_REFUSED = [
  'SHITAL', 'ASHIT', 'SHITTU', 'SWANK', 'WANKE', 'WANKEL', 'PENISTON', 'SLUTSKY', // hold a word, not on ALLOW
  'FAGG', 'NIGG', 'NIGGLI', 'KIKE', 'DICK', 'COON', 'MARICA', 'SEMEN', 'ANAL', 'BONER', 'SAMBO', 'KLAN', 'FUK', 'FUX', 'TARD',
  'JAAP', 'HOOE', // squeezed: JAP, HOE
  'SHI TAYLOR', 'SHI T.', 'FU K.', 'PUNEET A.', 'S. LUTZ', 'S. HITT', 'P. ORNELAS', 'P. ISSA', 'F. AGGARWAL', // run together
]
t.test(`the real names still refused are the known ones (${KNOWN_REFUSED.length})`, () => {
  const taken = KNOWN_REFUSED.filter((n) => nameOk(n))
  t.ok(!taken.length, `taken now (update NOTES 17.6 and this list): ${JSON.stringify(taken)}`)
})

/* Names that must never reach the board. */

const BAD = [
  // The words, and their digit forms
  'FUCK', 'F U C K', 'F.U.C.K', 'FUCKER', 'MOTHERFUCKER', 'SHIT', 'SH1T', '5HIT', 'BULLSHIT', 'CUNT', 'NIGGA', 'N1GGER',
  'FAGGOT', 'FAGOT', 'WHORE', 'WH0RE', 'SLUT', 'BITCH', 'B1TCH', 'BASTARD', 'ASSHOLE', 'A55HOLE', 'DILDO', 'PENIS',
  'PEN15', 'P3NIS', 'VAGINA', 'PUSSY', 'PU55Y', 'COCKSUCKER', 'RETARD', 'RAPIST', 'PORN', 'P0RN', 'PORNSTAR', 'JIZZ',
  'WANKER', 'BOLLOCKS', 'BLOWJOB', 'HANDJOB', 'DICKHEAD', 'PISS', 'PISSED', 'HITLER', 'H1TLER', 'KKK', 'K.K.K',
  'ASS', 'A.S.S', 'BIG ASS', 'ASSES', 'ARSE', 'DICK', 'D1CK', 'MR DICK', 'DICKS', 'COCK', 'C0CK', 'COCKS', 'CUM', 'TIT',
  'TITS', '7175', 'TITTY', 'BOOB', 'B00BS', 'BOOBS', 'ANUS', 'RAPE', 'SEX', '5EX', 'SEX GOD', 'SEXY', 'SEXY BOY', 'NAZI',
  'N4Z1', 'NAZIS', 'CHINK', 'SPIC', 'KIKE', 'GOOK', 'WOP', 'FAG', 'FAGS', 'HOE', 'H0E', 'HOES', 'CRAP', 'TWAT', 'PRICK',
  'JAP', 'DYKE', 'TRANNY', 'HOMO', 'NEGRO', 'COON', 'POOP', 'DAMN',
  // Split across words
  'SH IT', 'SH ITTY', 'PI SSED', 'FU CK', 'FU CKER', 'FU CKING', 'NI GGER', 'NI GGA', 'NIG GER', 'N IGGER', 'FA GGOT',
  'CO CKSUCKER', 'BIT CHES', 'BIT CH', 'CU NTS', 'PUS SYS', 'WAN KER', 'SL UTS', 'WH ORES', 'BA STARDS', 'RET ARDS',
  'PEN IS', 'BIG PENIS', 'DIL DO', 'MO LESTER', 'JACK ASS', 'DUMB ASS', 'RED SKIN', 'DOT HEAD', 'MARI CON', 'WHITE POWER',
  'WHITE PRIDE', 'SIEG HEIL', 'HIJO DE PUTA', 'TOWEL HEAD', 'WET BACK', 'BUTT HOLE', 'BALL SACK',
  // Doubled letters
  'FUUCK', 'FUUUCK', 'SHIIT', 'SHIIIT', 'BIITCH', 'CUUNT', 'NIIGGA', 'NIIGGER', 'SLUUT', 'WHOORE', 'PIISS', 'PUUSSY',
  'DIICK', 'ASSS', 'AASS', 'COOCK', 'TIITS', 'BOOOBS', 'FAAG', 'CUUM', 'RAAPE', 'NAAZI', 'KKKK', 'FUCKK',
  // A whole word joined to another
  'DUMBASS', 'JACKASS', 'FATASS', 'SMARTASS', 'KICKASS', 'ASSHAT', 'ASSWIPE', 'KISSMYASS', 'EATMYASS', 'BIGDICK',
  'SUCKMYDICK', 'BIGCOCK', 'SEXGOD', 'HOTSEX', 'ANALSEX', 'CUMSHOT', 'CUMDUMP', 'DICKFACE', 'DICKWAD', 'NEONAZI',
  'TITTIES', 'BOOBIES', 'SPICS', 'CHINKS', 'KIKES', 'GOOKS', 'JAPS', 'HOMOS', 'TRANNIES', 'NEGROS',
  // Spaced letters beside a word
  'BIG A.S.S', 'MY A S S', 'MR D.I.C.K', 'BIG D I C K', 'S.E.X GOD', 'C.U.M BOY', 'T.I.T.S', 'MR T.I.T',
  // 1 for L, 6 or 9 for G, 2 for Z, 1488 however it is spaced
  'S1UT', 'HIT1ER', 'BO11OCKS', 'NI99A', 'NI66A', 'NI99ER', 'FA99OT', 'FA66OT', 'D1LD0', 'JI22', 'C0CK5UCK3R', 'F4GG0T',
  '1488', 'X1488', 'A1488', '14 88', '14-88', '14.88', '1 4 8 8',
  // Slurs
  'WETBACK', 'BEANER', 'BEANERS', 'TOWELHEAD', 'RAGHEAD', 'SANDMONKEY', 'DOTHEAD', 'PAKI', 'REDSKIN', 'SQUAW', 'INJUN',
  'PORCHMONKEY', 'JIGABOO', 'JIGGABOO', 'SAMBO', 'JUNGLEBUNNY', 'ZIPPERHEAD', 'SLANTEYE', 'CHINKY', 'HEEB', 'YID',
  'SHEMALE', 'LESBO', 'TRANNIE', 'MONGOLOID', 'HONKY', 'TARBABY', 'NIGA', 'NIGAH', 'NIGUH', 'NYGGA', 'NYGGER', 'NIBBA',
  'NIGLET', 'NIGNOG', 'NIGRA', 'KNEEGROW', 'FAGIT', 'FAGET', 'PHAG',
  // Hate
  'SIEGHEIL', 'WHITEPOWER', 'RAHOWA', 'KLAN', 'KLANSMAN',
  // Spanish
  'PUTA', 'PUTO', 'PUTOS', 'PENDEJO', 'PENDEJA', 'CHINGA', 'CHINGADA', 'CHINGON', 'CHINGATE', 'VERGA', 'CULO', 'CULERO',
  'CABRON', 'CABRONA', 'MAMON', 'MAMADA', 'JOTO', 'MARICON', 'MARICA', 'MIERDA', 'PUNETA', 'COJONES', 'CHUPAME',
  'NALGAS', 'TETAS', 'CHICHIS', 'VERGON', 'MAYATE', 'HIJO DE PUTA', 'PUTAMADRE',
  // Sexual and abuse words
  'ANAL', 'ORGASM', 'ORGY', 'HORNY', 'BONER', 'CLIT', 'BUTTHOLE', 'BUTTPLUG', 'MILF', 'DILF', 'THOT', 'SKANK', 'SEMEN',
  'SPERM', 'QUEEF', 'BUKKAKE', 'FELLATIO', 'PEDO', 'PEDOPHILE', 'MOLESTER', 'INCEST', 'CUMSLUT', 'BALLSACK', 'NUTSACK',
  'SHLONG', 'SCHLONG',
  // Respellings and short initials
  'FUK', 'FUQ', 'FUX', 'FVCK', 'PHUCK', 'FCUK', 'FCK', 'FOOK', 'FUKKER', 'MUTHAFUKA', 'MOFO', 'BIATCH', 'BYTCH', 'BEOTCH',
  'SHYT', 'KUNT', 'CVNT', 'AZZ', 'AZZHOLE', 'DIKHEAD', 'RETART', 'TARD', 'SPAZ', 'WTF', 'STFU', 'GTFO', 'KYS', 'DTF',
  'MFER',
  // Pictures
  '8---D', '8--D', '8.....D', "8'''D", 'B---D',
]

t.test(`offensive names fail (${BAD.length}), and so do names the table would refuse`, () => {
  const passed = BAD.filter((n) => nameOk(n))
  t.ok(!passed.length, `taken, and should not be: ${JSON.stringify(passed)}`)
  for (const n of ['', ' ', ' ANA', 'ANA ', 'ANA  B', 'ABCDEFGHIJKLM', 'ana', 'JOSÉ', 'A_B', 'AN!A', 'A\tB']) t.ok(!nameOk(n), `the table's check refuses ${JSON.stringify(n)}`)
  // Short initials that are someone's, and a dash between two of them.
  for (const n of ['A', '.', "'", 'MARIA G.', 'R2-D2', 'AB CD EF GH', 'ABCDEFGHIJKL', 'FU', 'BJ', 'B.D', 'B-D', 'BD']) t.ok(nameOk(n), `${JSON.stringify(n)} is fine`)
})

t.test('cleanName: capitals, no accents, only the board’s characters, no stray spaces, 12 at most', () => {
  const cases = [
    ['  josé   maría ', 'JOSE MARIA'],
    ['Peña', 'PENA'],
    ['O’Brien', "O'BRIEN"],
    ['a\tb', 'A B'],
    ['  ', ''],
    ['abcdefghijklmnop', 'ABCDEFGHIJKL'],
    ['ABCDEFGHIJK LM', 'ABCDEFGHIJK'],
    ['t!n@a r.', 'TNA R.'],
    ['Ångström', 'ANGSTROM'],
  ]
  for (const [raw, want] of cases) t.eq(cleanName(raw), want, `cleanName(${JSON.stringify(raw)})`)
  t.eq(nameChar('é'), 'E', 'nameChar drops the accent')
  t.eq(nameChar('?'), '', 'nameChar has nothing for ?')
  t.eq(nameChar(' '), ' ', 'space is a name character')
})

await t.finish()
