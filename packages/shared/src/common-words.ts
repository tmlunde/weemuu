// Common English and Norwegian words (mentions choice 43's common-word rule, names-find.ts): a
// one-word name that is one of these (Map, Bok, web, Vista) is a name only after "@", after
// "project" or "prosjekt", or with a capital mid-sentence. At a sentence's start it is a maybe.
// Folded (æ→ae, ø→o, å→a). Each new false alarm the owner sees adds its word here and a sentence
// to tests/fixtures/names-sentences.json.

const EN = `
a about above after again against all almost also always am an and any app apps are area around as ask at away
back bad base be because been before being below best better between big bit black blue board body book both box
break bring build bug but buy by call camera can card case cell change chat check city class clean clear close
code cold come common copy core cost could country cover create cut dark data day deal design desk did do does
doing done door down draft draw drive drop each early earth east easy edge edit end even event ever every eye
face fact fail fair fall far fast feed field file fill final find fine fire first fish fix flow fly folder follow
font food for form free from front full fun game gate get give glass go goal good green grid group grow guide
had half hand hard has have he head health hear heart help her here high hold home hook host hot how human i
idea if image in into is issue it item its job join just keep key kind know lab land large last late lead learn
left less let level life light like line link list little live load local lock log long look loop low made mail
main make man many map mark match may me mean meet memory menu might mind mine model more most move much must my
name near need net new news next nice night no node none north not note now number of off office often old on once
one only open or order other our out over own page paint pair paper part pass path pay people pick picture piece
place plan play point pool post power press print problem process project pull push put quick quiet rain range
rate read ready real record red release repo report rest result review right ring road rock role room root round
row rule run safe same save scale scan school screen sea search second see sell send server set shape share she
shell ship shop short should show side sign simple site size sky small snow so some sound south space spark start
state step still stop store story street style such sun sure system table tag take talk task team test text than
that the their them then there these they thing think this those time tip to today too tool top touch track trade
tree true try turn type under unit up us use user very view voice wait walk wall want was watch water wave way we
weather web week well were west what when where which while white who why will wind window with word work world
would write yard year yes you your zone
`;

const NO = `
alle aldri alt andre arbeid av bak bare bedre begge bildet bilde bil bok bort bra bruk bruke bryter by både da dag
dagen data de deg del dem den denne der dere det dette disse du dør eller en ende enda eneste er et ett etter feil
fem fil filen fint fire fisk fjell fjord for foran form formel fra fram frem fremdeles fri ganske gammel gang gi
gjør gjøre god godt grense gruppe gå går ha hadde hage bok havet hele helt hen her hit hjem hjelp hode hos hus hva
hvem hver hvis hvor hvordan hvorfor høy i igjen ikke inn inne ja jeg jo jobb kamera kan kanskje kart kartet klar
klokke kode kom komme kort kunne kveld kyst land lang lett liste litt liv lys lite lyd lage laks laget lagt legge
lengre lese linje lite mange mat med meg mellom men mer mest mindre mitt mye må måte natt ned nede nei nest neste
noe noen nok nord now nu nye ny nå når og også om opp oppe oss over plan plass prosjekt prosjektet rask rett rom
rundt sak samme se seg selv sett side sist skal skip skjerm skog skole slik slutt små snart som spør sted stein
stor stort sted strøm sjø sjøen sånn så tid tidlig til ting tre tur ut ute uten vann vannet vannlinje vista
var veg vei vel vend verden vi vil vind virke vår være wave web øst år åpen åpne
alltid altså annen annet antall arbeide bakgrunn begynne behov beste bestemme betyr bra bunn burde bygg bygge
dårlig egen eget egentlig eksempel enkel enkelt ennå fant fare farge farger fast fikse finne finnes flere flott
folk forhold forklare forslag fort fortsatt fremtid først gammelt gjelder gjerne godta gjort hadde handle hente
hjelpe hilsen holde huske høre ideer ide igang ingen innen kalle klare klart koste kostnad kunde kunder laste
lage legg leser levere lik like linker lyse mangler mangel melding meldinger mener mening merke minne mulig
måned navn nettside nettet nok nummer ordne ordre passe penger plassen plattform poeng prøve punkt rapport
regne riktig rolig sammen sende sette siden sikker sjekke skal skrive skjer slette snakke spesiell spille
starte stemme stille store styre svar svare system søke takk tall tanke tegne tenke test teste tilbake time
timer trenger tro trykke uke under uttrykk valg vanlig vanskelig vente vet video vis vise viser visst velge
`;

export const COMMON_WORDS: ReadonlySet<string> = new Set(
  `${EN} ${NO}`
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").normalize("NFD").replace(/\p{M}+/gu, "")),
);
