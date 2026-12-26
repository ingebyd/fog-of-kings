// Provisional roles for the visual study. Equipment is independent of rank.
// Each brass silhouette uses a 100-unit square and even-odd cutouts.
export const unitTypes = [
  {name:'Spy', strength:1, path:
    'M50 1Q19 9 13 43L3 76 35 94 21 62Q21 40 50 24 79 40 79 62L65 94 97 76 87 43Q81 9 50 1Z M27 50L46 55 42 64 29 60Z M73 50L54 55 58 64 71 60Z M29 74L50 67 71 74 50 99Z'},
  {name:'Scout', strength:2, path:
    'M0 50Q50 -27 100 50 50 127 0 50Z M15 50Q50 0 85 50 50 100 15 50Z M64 50A14 14 0 1 0 36 50 14 14 0 1 0 64 50Z'},
  {name:'Trapper', strength:3, path:
    'M50 43C64 43 82 67 83 80Q84 99 65 94Q50 89 35 94 16 99 17 80C18 67 36 43 50 43Z M30 3C44 -4 53 32 40 36C25 42 17 9 30 3Z M70 3C56 -4 47 32 60 36C75 42 83 9 70 3Z M5 26C17 17 32 47 21 54C8 62 -6 34 5 26Z M95 26C83 17 68 47 79 54C92 62 106 34 95 26Z',
    ability:'Disarms traps'},
  {name:'Warrior', strength:4, path:
    'M4 46 50 20 96 46V78L50 52 4 78Z'},
  {name:'Lieutenant', strength:5, path:
    'M4 39 50 13 96 39V61L50 35 4 61Z M4 72 50 46 96 72V94L50 68 4 94Z'},
  {name:'Captain', strength:6, path:
    'M4 26 50 1 96 26V42L50 17 4 42Z M4 54 50 29 96 54V70L50 45 4 70Z M4 82 50 57 96 82V98L50 73 4 98Z'},
  {name:'Major', strength:7, path:
    'M4 39 50 12 96 39V70L50 43 4 70Z M50 54 72 76 50 98 28 76Z'},
  {name:'Colonel', strength:8, path:
    'M4 28 50 4 96 28V48L50 24 4 48Z M4 59 50 35 96 59V79L50 55 4 79Z M50 63 68 81 50 99 32 81Z'},
  {name:'General', strength:9, path:
    'M4 22 50 0 96 22V36L50 14 4 36Z M4 46 50 24 96 46V60L50 38 4 60Z M4 70 50 48 96 70V84L50 62 4 84Z M50 69 65 84 50 99 35 84Z'},
  {name:'King', strength:10, path:
    'M0 18 30 45 50 3 70 45 100 18 87 73H13Z M50 37 40 53 50 67 60 53Z M12 81H88V94H12Z'},
  {name:'Trap', strength:null, path:
    'M2 5L28 22 15 27 39 42 27 47 47 69H53L73 47 61 42 85 27 72 22 98 5Q100 51 66 75L94 81 91 93 9 93 6 81 34 75Q0 51 2 5Z M37 43H63V54H37Z'},
  {name:'Flag', strength:null, path:
    'M11 18 9 10 18 0 27 10 25 18V99H11Z M33 18C56 2 73 34 98 16V65C72 83 55 51 33 67Z'}
]

// The older plateau still pairs ten portraits with the same strength numbers.
export const portraits = [1,2,3,4,9,10,8,5,6,7].map(n=>unitTypes[n-1])

// Rows as seen by the owner. Special pieces get a full-width emblem, no zero.
const byName = new Map(unitTypes.map(unit=>[unit.name, unit]))
export const sampleRows = [
  ['Scout','Warrior','Captain','Major','General','Colonel','Captain','Major','Warrior','Scout'],
  ['Scout','Captain','Trapper','Major','Colonel','Scout','Trapper','Warrior','Lieutenant','Scout'],
  ['Trap','Scout','Trap','Trapper','Scout','Lieutenant','Warrior','Scout','Trap','Captain'],
  ['Trapper','Trap','Lieutenant','Trap','Spy','King','Flag','Trapper','Trap','Lieutenant']
].map(row=>row.map(name=>byName.get(name)))
