/**
 * Word lists for Keyword (the daily 5-letter word game).
 *   ANSWERS: words from data science, AI, software, security and networking that a reader of
 *            this paper knows (no names, no acronyms, no obscure jargon).
 *   GUESSES: everyday English words that are also accepted as guesses.
 * Shared by the browser (to play) and the server (to check posted results).
 */

const ANSWERS_RAW = `
model token logit layer array graph query table index epoch batch learn noise scale shape
slice split stack queue pixel voxel frame merge float input label class agent align chain
chart cloud cache crawl debug delta depth embed error fetch field fuzzy heads logic macro
match media mixer order parse patch pivot point proxy prune range ratio regex relay rerun
reset route score serve setup shard shell sigma solve spark state store style sweep topic
trace trait tuple types union value vault virus watch while width write yield crash bytes
async audit bench block bloom boost bound brain brute build check clone clock count crypt
cyber datum digit drift event fault flash flood fraud guard image issue level limit local
login mount mutex octet onion phase phish pipes plain ports power print probe qubit radix
raise ridge robot roots scope sense shift smart space spoof steps swaps tasks timer tools
total track trust valid video admin alias alert basic chunk codec cores curve cycle dense
edges email entry fiber flags focus lasso latch modem naive panel paths peers prime quota
ranks share spike stats theta throw trial truth axiom nodes cells loops codes views zeros
pairs seeds trees units files lines terms notes rules tests costs users pages worms
`;

const GUESSES_RAW = `
about above abuse actor acute admit adopt adult after again agree ahead alarm album alike
alive allow alone along alter among anger angle angry apart apple apply arena argue arise
aside asset audio avoid award aware badly baker bases basis beach began begin begun being
below birth black blame blind blood board booth brand bread break breed brief bring broad
broke brown built buyer cable carry catch cause chair chase cheap chest chief child chose
civil claim clean clear click close coach coast could court cover craft cream crime cross
crowd crown daily dance dated dealt death debut delay doing doubt dozen draft drama drawn
dream dress drill drink drive drove dying eager early earth eight elite empty enemy enjoy
enter equal every exact exist extra faith false fifth fifty fight final first fixed fleet
floor fluid force forth forty forum found frank fresh front fruit fully funny giant given
glass globe going grace grade grand grant grass great green gross group grown guess guest
guide happy heart heavy hence horse hotel house human ideal inner joint judge known large
laser later laugh lease least leave legal light links lives loose lower lucky lunch lying
magic major maker march maybe mayor meant metal might minor minus mixed money month moral
motor mouse mouth movie music needs never newly night north noted novel nurse occur ocean
offer often other ought paint paper party peace phone photo piece pilot pitch place plane
plant plate pound press price pride prior prize proof proud prove queen quick quiet quite
radio rapid reach ready refer right rival river roman rough round royal rural scene sharp
sheet shelf shirt shock shoot short shown sight since sixth sixty sized skill sleep slide
small smile smoke solid sorry sound south spare speak speed spend spent spoke sport staff
stage stake stand start steam steel stick still stock stone stood storm story strip stuck
study stuff sugar suite super sweet taken taste taxes teach teeth thank theft their theme
there these thick thing think third those three threw tight times tired title today touch
tough tower trade train treat trend tried tries truck truly twice under undue unity until
upper upset urban usage usual visit vital voice waste water wheel where which white whole
whose woman women world worry worse worst worth would wound wrong wrote young youth aback
abbey abide abort acorn adapt added adore aisle alien alley allot alloy aloft alpha amber
amend amino ample amuse angel ankle annex apron arbor armor aroma arrow ashes atlas attic
avert awake awful bacon badge bagel balmy banjo barge baron basil bathe baton beads beard
beast beech beefy beige belly berry bible bison bites blade bland blank blast blaze bleak
blend bless blimp blink bliss bloat blond blown blues bluff blunt blurb blurt blush boast
boats bonus books boots bored bossy botch bough boxer brace braid brake brass brave bravo
brawl brick bride brine brink brisk broil brook broom broth brush buddy budge buggy bugle
bulky bully bunch bunny burnt burst bushy cabin cadet camel canal candy canoe caper cargo
carol carve cases caste cater cedar chalk champ chant chaos charm chess chick chili chill
chimp chirp choir choke chord chore churn cider cigar cinch circa civic clamp clang clash
clasp claws clerk cliff climb cling cloak cloth clove clown clubs clump coals cobra cocoa
coins comet comic comma condo coral corny couch cough coupe crack cramp crane crank crate
crave crazy creak creek creep crepe crest crisp crook crude cruel crumb crush crust cubic
curly curry curse dairy daisy dandy decay decor decoy deity delve demon denim depot derby
devil diary dicey diner dingy dirty disco ditch ditto dizzy dodge dogma dolly donor donut
dough dowel downy draws dread dried droid drone drool droop drown druid dummy dumpy dunce
dusky dusty dwarf dwell eagle easel eaten ebony edict eerie egret eject elbow elder elect
elegy elope elude ember emote endow envoy equip erase erode erupt essay ethic evade evoke
exalt excel exert exile expel fable facet fairy fancy farce fatal fatty feast feign felon
femur fence ferry fever fiend fiery filth finch fishy flair flake flame flank flare flask
flick fling flint flirt flock flora flour flown flunk flush flute foamy focal foggy folly
foray forge forgo forte foyer frail freak fried frill frisk frock frost froth froze fudge
fungi funky furry fussy gamma gauge gaunt gauze gavel gecko geese genie genre ghost ghoul
giddy gizmo gland glare glaze gleam glide glint gloat gloom glory gloss glove gnome golem
goose gorge gouge gourd grain grape grasp grate grave gravy graze greed greet grief grill
grime grimy grind gripe grits groan groom grope grout grove growl gruel gruff grunt guava
guild guilt guise gulch gully gumbo gusto gusty habit hairy halve handy hardy harsh haste
hasty hatch haunt haven havoc hazel heady heard heath heave hedge hefty heist hello helix
hinge hippo hitch hoard hobby hoist holly honey honor horde hound humid humor hunch husky
hutch hydro hyena hyper icily icing idiom igloo imply inane inbox incur inept inert infer
ingot inlay inlet irate irony itchy ivory jaunt jazzy jelly jerky jetty jewel jiffy joker
jolly joust juice juicy jumbo jumpy juror karma kayak kebab khaki kiosk kitty knack knead
kneel knelt knife knock knoll koala lager lance lanky lapel lapse larva latte lathe leafy
leaky leapt ledge leech leggy lemon lemur libel lilac limbo linen liner lingo lipid liver
llama lobby lofty lodge loopy lorry lousy lover lowly loyal lucid lumen lumpy lunar lunge
lurch lurid lyric macaw macho madam mango mangy mania manic manly manor maple marsh mason
mauve maxim mealy meaty medal melee melon mercy merit merry messy metro midst mimic mince
mirth miser misty mocha mogul moist molar moldy monks moody moose mossy motel motif motto
mound mourn mousy mover mower mucky muddy mulch mummy munch mural murky mushy musky musty
nadir nanny nasal nasty natal naval navel needy neigh nerdy nerve newer nicer niche niece
ninja ninth noble nobly noisy nomad notch nudge nutty nylon oaken oasis oddly olive omega
onset opera optic orbit organ otter ounce outdo outer overt owing owner oxide ozone paddy
pansy parka parry pasta paste pasty patio patty pause payee peach pearl pecan pedal penny
perch peril perky pesky petal petty phony piano picky piety piggy pinch pinky pious piper
pique pixie pizza plaid plank plaza plead pleat plumb plume plump plunk plush poach poker
polar polka poppy porch poser posse pouch pouty prank prawn preen prick primo prism privy
prone prong prose prowl prude psalm pudgy puffy pulpy pulse punch pupil puppy puree purge
purse pushy quack quail quake qualm quart quash quasi quest quill quirk quote rabbi rabid
racer radar radii rainy rally ramen ranch rarer raspy raven rayon razor rebar rebel rebus
rebut recap recur reedy regal rehab reign relax relic remit renal renew repay repel reply
resin retch retro retry reuse revel rhino rhyme rider rifle rigid rigor rinse ripen riper
risen riser risky rivet roach roast rocky rodeo rogue roomy roost rotor rouge rowdy rower
ruddy ruder rugby ruler rumba rumor rupee rusty sadly safer saint salad salon salsa salty
salve salvo sandy saner sassy satin sauce saucy sauna saute savor savvy scald scalp scaly
scamp scant scare scarf scary scoff scold scone scoop scorn scour scout scowl scram scrap
screw scrub scrum scuba sedan seedy segue seize sepia serum sever shack shade shady shaft
shake shaky shalt shame shank shark shave shawl shear sheen sheep sheer shine shiny shire
shirk shone shook shore shorn shout shove showy shrew shrub shrug shuck shunt sieve silky
silly sinew singe siren skate skier skiff skimp skirt skulk skull skunk slain slang slant
slash slate sleek sleet slept slick slime slimy sling slink slope slosh sloth slump slung
slurp slush slyly smack smash smear smell smelt smirk smite smock smoky snack snail snake
snare snarl sneak sneer snide sniff snipe snoop snore snort snout snowy snuck snuff soapy
sober soggy solar sonar sonic sooty soupy spade spank spasm spawn spear speck spell spice
spicy spied spiel spiky spill spilt spine spiny spire spite splat spoil spook spool spoon
spore spout spray spree sprig spunk spurn spurt squad squat squib stain stair stale stalk
stall stamp stank stare stark stash stave steak steal steed steep steer stern stiff sting
stink stint stoic stoke stole stomp stony stool stoop stork stout stove strap straw stray
strut stump stung stunk stunt suave sulky sully sunny surer surge surly sushi swamp swarm
swash swath swear sweat swell swept swift swill swine swing swirl swish swoon swoop sword
swore sworn swung syrup tabby taboo tacit tacky taffy taint tally talon tamer tango tangy
taper tapir tardy tarot taunt tawny teary tease teddy teens tempo tenet tenor tense tenth
tepid terse testy thief thigh thorn thumb thump thyme tiara tibia tidal tiger tilde timid
tipsy titan tithe toast tonal tonic tooth topaz torch torso torus totem toxic toxin tract
trail tramp trash trawl tread triad tribe trice trick trite troll troop trope trout trove
truce trump trunk truss tubal tuber tulip tumor tunic turbo tutor twang tweak tweed tweet
twill twine twirl twist tying udder ulcer ultra umbra uncle uncut unfit unify unlit unmet
untie unzip usher usurp utter vague valet valor valve vapid vapor vaunt vegan venom venue
verge verse verve vicar vigil vigor villa vinyl viola viper viral visor vista vivid vixen
vocal vodka vogue voila vomit voter vouch vowel vying wacky wafer wager wagon waist waive
waltz warty weary weave wedge weedy weigh weird whack whale wharf wheat whelp whiff whine
whiny whirl whisk whoop widen widow wield wimpy wince winch windy wiser wispy witch witty
woken woody wooly woozy wordy wrack wrath wreak wreck wrest wring wrist wrung wryly yacht
yearn yeast yummy zebra zesty zonal words games plays makes takes gives parts years weeks
hours sites
`;

const toList = (raw: string) => [...new Set(raw.split(/\s+/).filter((w) => /^[a-z]{5}$/.test(w)))].map((w) => w.toUpperCase());

export const ANSWERS: string[] = toList(ANSWERS_RAW);

const ALLOWED = new Set([...ANSWERS, ...toList(GUESSES_RAW)]);

export const isAllowedWord = (w: string) => ALLOWED.has(w.toUpperCase());
