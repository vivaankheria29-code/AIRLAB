// Build part_labels.json: science names for the meshes inside downloaded models.
//
// Model creators name their meshes things like "hartZBrush_defualt_group_Heart_Tex_0" or
// "Sphere.005". AirLab turns those into real names with a short explanation, using:
//   1. per-model rules (for models whose names need a human check),
//   2. a science glossary (organelles, organs, planets, atoms, ...), matched in English and
//      in the other languages that model creators used (Spanish, Turkish, Russian, ...),
//   3. a label for the whole model, chosen from its title.
// Pieces that cannot be identified are called "Unnamed piece" instead of being given a guess.
//
// Run:  node tools/build-part-labels.mjs   (writes web/public/part_labels.json)
// Patterns are plain regular expression sources, read by web/lib/airlab/labels.js. They are tested
// against names that are lower-cased, split at capitals and digits, and with every character
// that is not a-z or 0-9 turned into a space.
import { writeFileSync } from 'node:fs';

// (pattern, name, description[, domains]) in priority order: specific terms before general ones.
// domains limits a term to models about "atom", "space", "cell" or "body".
const GLOSSARY = [
    // ---------- space ----------
    [String.raw`\b(bezier ?circle|orbit( track)?s?)\b`, "Orbit path", "The path this object follows as it travels around the Sun (or around its planet). Real orbits are slightly stretched circles called ellipses.", ["space"]],
    [String.raw`\b(circle|tube)\b`, "Orbit path", "The path a planet follows as it travels around the Sun. Real orbits are slightly stretched circles called ellipses.", ["space"]],
    [String.raw`\b(orbit( track)?s?|circle)\b`, "Electron orbit", "The path drawn for electrons moving around the nucleus. Scientists now know electrons are more like a cloud than a neat track, but rings make the energy levels easy to see.", ["atom"]],
    [String.raw`\bsaturn ?rings?\b|\brings\b`, "Saturn's rings", "Saturn's rings are made of billions of pieces of ice and rock, from tiny grains to chunks as big as a house. They are very wide but mostly less than 1 km thick.", ["space"]],
    [String.raw`\bsun ?corona\b|\bcorona\b`, "Sun's corona", "The corona is the Sun's thin outer atmosphere. It is over a million degrees Celsius, much hotter than the Sun's surface.", ["space"]],
    [String.raw`\bsun\b|\bsol\b|\bsole\b`, "Sun", "The Sun is the star at the centre of our solar system. Its gravity keeps the planets in orbit and its light and heat make life on Earth possible.", ["space"]],
    [String.raw`\bmercur(y|io)\b`, "Mercury", "Mercury is the smallest planet and the closest to the Sun. It has almost no air, so it is very hot in the day and freezing at night.", ["space"]],
    [String.raw`\bvenus\b`, "Venus", "Venus is the second planet from the Sun and the hottest, because its thick carbon dioxide air traps heat. It spins backwards compared with most planets.", ["space"]],
    [String.raw`\bnuvem\b|\bclouds?\b`, "Earth's clouds", "A layer showing Earth's clouds. Clouds are made of tiny water droplets and ice crystals and are part of the water cycle.", ["space"]],
    [String.raw`\b(earth|tierra|terra|erath)\b`, "Earth", "Earth is the third planet from the Sun and the only place we know has life. About 71% of its surface is covered by water.", ["space"]],
    [String.raw`\b(moon|luna|lune)\b`, "Moon", "A moon is a natural object that orbits a planet. Earth's Moon is about a quarter of Earth's width and causes ocean tides.", ["space"]],
    [String.raw`\b(mars|marte)\b`, "Mars", "Mars is the fourth planet, called the Red Planet because of rusty iron in its soil. It has the tallest volcano in the solar system, Olympus Mons.", ["space"]],
    [String.raw`\b(ceres|asteroid[a-z]*)\b`, "Asteroid belt", "The asteroid belt is a ring of rocky objects between Mars and Jupiter. Ceres, the biggest object there, is a dwarf planet.", ["space"]],
    [String.raw`\bjupiter ?atmosphere\b`, "Jupiter's atmosphere", "Jupiter's cloud layers of hydrogen and helium, with bands and the Great Red Spot, a storm bigger than Earth.", ["space"]],
    [String.raw`\b(jupiter|giove)\b`, "Jupiter", "Jupiter is the largest planet, a gas giant more than 11 times wider than Earth. Its Great Red Spot is a storm that has lasted hundreds of years.", ["space"]],
    [String.raw`\b(saturn|saturno)\b`, "Saturn", "Saturn is the sixth planet, a gas giant famous for its bright rings. It is so light for its size that it would float in a big enough bath of water.", ["space"]],
    [String.raw`\b(uranus|urano)\b`, "Uranus", "Uranus is the seventh planet, an ice giant that spins on its side, so each pole gets about 42 years of sunlight and then 42 years of darkness.", ["space"]],
    [String.raw`\b(neptune|nettuno|neptuno)\b`, "Neptune", "Neptune is the eighth and farthest planet from the Sun. It is an ice giant with the fastest winds in the solar system.", ["space"]],
    [String.raw`\bpluto(ne)?\b|\bplut[oó]n\b`, "Pluto", "Pluto is a dwarf planet in the Kuiper Belt beyond Neptune. It is smaller than Earth's Moon.", ["space"]],
    [String.raw`\b(here|marker)\b`, "Position marker", "A marker added by the model's creator to point something out. It is not a space object.", ["space"]],

    // ---------- atoms and molecules ----------
    [String.raw`\bk ?3050f ?8\b|\bazot\b|\bnitrogen\b`, "Nitrogen atom", "A nitrogen atom (shown in blue in the usual colour code). Nitrogen is found in every protein and makes up most of the air."],
    [String.raw`\bk ?ff0d0d\b|\boxygen\b|\boksijen\b|\bkislorod\b`, "Oxygen atom", "An oxygen atom (shown in red in the usual colour code). Oxygen forms two bonds and is in water, sugar and the air we breathe."],
    [String.raw`\bk ?ffffff\b|\bhydrogen\b|\bhidrojen\b|\bvodorod\b`, "Hydrogen atom", "A hydrogen atom (shown in white in the usual colour code). It is the smallest atom and forms one bond."],
    [String.raw`\bk ?909090\b|\bkarbon\b|\bcarbon\b|\buglerod\b`, "Carbon atom", "A carbon atom (shown in grey or black in the usual colour code). Carbon forms four bonds, which is why it can build the large molecules of life."],
    [String.raw`\bmetal coordination\b|\bpbonds\b`, "Iron-haem bonds", "Bonds that hold the iron atom inside each haem group. The iron is where an oxygen molecule attaches."],
    [String.raw`\bribbons?\b`, "Protein chains", "Ribbons show how each protein chain is folded. Haemoglobin has four chains, each holding one haem group."],
    [String.raw`\b(bonds?|bound|connection|connector|stick|bag)\b`, "Chemical bond", "A stick shows a chemical bond: atoms sharing electrons, which holds them together in the molecule."],
    [String.raw`\batoms\b`, "Atoms", "The balls show the individual atoms in the molecule."],
    [String.raw`\bneytron[a-z]*\b|\bneutrons?\b`, "Neutron", "A neutron is a particle in the nucleus with no electric charge. Neutrons help hold the nucleus together."],
    [String.raw`\bproton[a-z]*\b`, "Proton", "A proton is a positively charged particle in the nucleus. The number of protons decides which element the atom is."],
    [String.raw`\bnucleons?\b`, "Proton or neutron", "A particle in the nucleus. Nuclei are made of protons (positive) and neutrons (no charge); this model draws them the same way."],
    [String.raw`\belectron radius\b`, "Electron shell", "A shell (energy level) where electrons are found around the nucleus.", ["atom"]],
    [String.raw`\be?lec[a-z]*rony? ?\d ?ur\b|\belectrons?\b|\belectron trail\b|\bparticle trail\b|\btrail\b`, "Electron", "An electron is a tiny particle with a negative charge that moves around the nucleus. Electrons are what atoms share or swap to make bonds."],
    [String.raw`\bs orbital\b`, "s orbital", "The s orbital is the ball-shaped region closest to the nucleus where electrons are most likely to be found. It holds up to 2 electrons.", ["atom"]],
    [String.raw`\bp orbital\b`, "p orbitals", "The p orbitals are dumbbell-shaped regions where electrons are likely to be found. Together they hold up to 6 electrons.", ["atom"]],
    [String.raw`\bobolochka\b`, "Electron cloud", "The outer surface of the atom: the space where its electrons move. Most of an atom is empty space.", ["atom"]],
    [String.raw`\bnucleus core\b|\bjadro\b|\bnucleus\b|\bcore\b`, "Nucleus", "The nucleus is the tiny, heavy centre of the atom, made of protons and neutrons. It holds almost all of the atom's mass.", ["atom"]],

    // ---------- cells ----------
    [String.raw`\b(nucle[a-z]* (membrane|envelope|shell)|nuclear ?envelope|nucleus ?shell)\b`, "Nuclear envelope", "The nuclear envelope is a double membrane around the nucleus. It protects the DNA and lets only some molecules in and out.", ["cell"]],
    [String.raw`\bnuclear ?pores?\b`, "Nuclear pores", "Nuclear pores are gates in the nuclear envelope. They let messages (RNA) out of the nucleus and proteins in."],
    [String.raw`\bnucleol[a-z]*\b|\bcentro nucleo\b`, "Nucleolus", "The nucleolus is a dense spot inside the nucleus that makes ribosomes, the cell's protein builders.", ["cell"]],
    [String.raw`\bheterochromatin\b`, "Chromatin (tightly packed)", "Heterochromatin is DNA wound up very tightly. Genes in it are mostly switched off."],
    [String.raw`\bchromatin\b|\bcromatina\b`, "Chromatin", "Chromatin is the cell's DNA wrapped around proteins. When the cell divides it coils up into chromosomes."],
    [String.raw`\b(nucle[uo]s?|nucleous|nuclues|nucleo( mayor)?|nukleus|cekirdek|yadro)\b`, "Nucleus", "The nucleus is the cell's control centre. It holds the DNA, the instructions for building and running the cell.", ["cell", "body"]],
    [String.raw`\b(rna)\b`, "RNA", "RNA carries copies of genes from the nucleus to the ribosomes, where they are read to build proteins."],
    [String.raw`\bproteins?\b`, "Proteins", "Proteins are molecules that do most of the work in a cell, from building structures to speeding up chemical reactions."],
    [String.raw`\bmitochondri[a-z]* (external|outer|outter)( membranes?)?\b|\bmitakondri d\b`, "Mitochondrion outer membrane", "The smooth outer skin of a mitochondrion. It controls which molecules can enter."],
    [String.raw`\bmitochondri[a-z]* (inside|inner|internal)\b|\bmitakondri i\b|\binetrior mito\b|\bcristae\b`, "Mitochondrion inner membrane", "The folded inner membrane of a mitochondrion (the folds are called cristae). Most of the cell's energy (ATP) is made here."],
    [String.raw`\bmitakondri s\b|\bmitochondri[a-z]* matrix\b`, "Mitochondrion matrix", "The fluid inside a mitochondrion, where food molecules are broken down to release energy."],
    [String.raw`\b(mitochondri[a-z]*|mitocondri[a-z]*|mitakondri[a-z]*)\b`, "Mitochondrion", "Mitochondria are the cell's power stations. They use oxygen to release energy from food (cellular respiration)."],
    [String.raw`\bchloroplast[a-z]*\b|\bkloroplast\b|\bcloroplast[a-z]*\b`, "Chloroplast", "Chloroplasts are found in plant cells. Their green chlorophyll traps sunlight to make food by photosynthesis."],
    [String.raw`\bthylakoids?\b|\bgrana\b`, "Thylakoids", "Stacks of flat discs inside a chloroplast where light energy is captured."],
    [String.raw`\b(particulas|esfera|media esfera) golgi\b|\bgolgi (vesicles?|particles?)\b|\bgolgi sivisi\b`, "Golgi vesicles", "Small bubbles that bud off the Golgi apparatus, carrying packed proteins to where they are needed."],
    [String.raw`\bgolgi\b`, "Golgi apparatus", "The Golgi apparatus is the cell's post office. It sorts, packs and ships proteins in small bubbles called vesicles."],
    [String.raw`\brough smooth er\b`, "Endoplasmic reticulum", "The endoplasmic reticulum (ER) is a network of membranes. The rough part (with ribosomes) builds proteins; the smooth part makes fats.", ["cell"]],
    [String.raw`\bsmoo?th ?(er|endoplasmic)\b|\breticulo esponjoso\b|\bser\b`, "Smooth endoplasmic reticulum", "Smooth ER is a network of tubes without ribosomes. It makes fats (lipids) and helps remove harmful substances."],
    [String.raw`\bfloating ribosomes?\b|\bribosom[a-z]*\b|\bribozom[a-z]*\b|\bribosoma[a-z]*\b`, "Ribosomes", "Ribosomes are tiny machines that read RNA messages and join amino acids together to build proteins."],
    [String.raw`\bro[ug]+h ?(er|endoplasmic)\b|\brer\b|\breticulo endoplasmatico\b`, "Rough endoplasmic reticulum", "Rough ER is a folded membrane covered in ribosomes. It builds proteins and sends them to the Golgi apparatus."],
    [String.raw`\b(rough smooth er|endoplasmic[a-z ]*|endoplazmik retikulum|er)\b`, "Endoplasmic reticulum", "The endoplasmic reticulum (ER) is a network of membranes that makes proteins (rough ER) and fats (smooth ER) and moves them through the cell."],
    [String.raw`\b(lysosom[a-z]*|lisosom[a-z]*|lizozom[a-z]*)\b`, "Lysosome", "Lysosomes are small sacs full of digestive enzymes. They break down waste and worn-out cell parts."],
    [String.raw`\bendosome\b`, "Endosome", "An endosome is a bubble that forms when the cell membrane folds inward to bring material into the cell."],
    [String.raw`\bcentral vacuole\b`, "Central vacuole", "The large central vacuole stores water in a plant cell. When it is full it pushes against the wall and keeps the plant firm."],
    [String.raw`\b(vacuol[a-z]*|vacoule|vakuol)\b`, "Vacuole", "Vacuoles are storage sacs that hold water, food or waste. Plant cells have one big one; animal cells have small ones."],
    [String.raw`\bvesicle[a-z]*\b`, "Vesicle", "Vesicles are tiny bubbles of membrane that carry materials around the cell and to the cell membrane."],
    [String.raw`\b(centriol[a-z]*|sentrozom|centrosome)\b`, "Centrioles", "Centrioles are a pair of short tubes near the nucleus. They help pull chromosomes apart when an animal cell divides."],
    [String.raw`\bmicrotub[a-z]*\b`, "Microtubules", "Microtubules are hollow tubes in the cytoskeleton. They give the cell shape and act as tracks for moving things."],
    [String.raw`\bmicrofilament[a-z]*\b|\bfilamentos\b`, "Microfilaments", "Microfilaments are thin protein threads in the cytoskeleton that help the cell move and change shape."],
    [String.raw`\bcytoskeleton\b|\bcitoesqueleto\b`, "Cytoskeleton", "The cytoskeleton is a web of protein fibres that supports the cell, gives it shape and moves things around inside it."],
    [String.raw`\baquaporins?\b`, "Aquaporins", "Aquaporins are channel proteins in the cell membrane that let water move in and out of the cell quickly."],
    [String.raw`\bphospholipids?\b|\bbi ?layer\b|\blipid bilayer\b`, "Cell membrane (phospholipids)", "The cell membrane is made of two layers of phospholipid molecules. It controls what enters and leaves the cell."],
    [String.raw`\bcell ?wall\b|\bpared celular\b|\bhucre duvari\b`, "Cell wall", "The cell wall is a stiff layer of cellulose outside a plant cell's membrane. It supports and protects the cell. Animal cells do not have one.", ["cell"]],
    [String.raw`\b(cell ?membrane|plasma ?membrane|membrane|membrana|membran)\b`, "Cell membrane", "The cell membrane is a thin, flexible skin around the cell. It controls what goes in and out.", ["cell"]],
    [String.raw`\b(cytoplasm|citoplasma|plasma celular|sitoplazma)\b`, "Cytoplasm", "Cytoplasm is the jelly-like fluid that fills the cell. The organelles float in it and many chemical reactions happen there."],
    [String.raw`\bcell ?body\b`, "Cell body (cytoplasm)", "The main body of the cell, filled with cytoplasm, around the nucleus."],
    [String.raw`\bnutrients?\b`, "Nutrient particles", "Small particles the model's creator marked as nutrients: food molecules that the cell takes in and uses."],

    // ---------- body ----------
    [String.raw`\bvalves?\b`, "Heart valves", "Heart valves are flaps that open and close with each beat. They make blood flow in one direction only."],
    [String.raw`\bcoronary sinus\b`, "Coronary sinus", "The coronary sinus is a vein on the back of the heart that collects blood from the heart muscle itself."],
    [String.raw`\b(heart|corazon|kalp|hart)\b`, "Heart", "The heart is a muscle about the size of your fist. It pumps blood around your body about 100,000 times a day."],
    [String.raw`\btracheal cartilages?\b`, "Tracheal cartilage rings", "C-shaped rings of cartilage that keep the windpipe open so air can always get through."],
    [String.raw`\btrachea\b`, "Trachea (windpipe)", "The trachea is the tube that carries air from your throat down to your lungs."],
    [String.raw`\blungs?\b`, "Lungs", "The lungs take oxygen from the air into the blood and remove carbon dioxide when you breathe out."],
    [String.raw`\bthyroid( gland)?\b`, "Thyroid gland", "The thyroid is a butterfly-shaped gland in the neck. Its hormones control how fast the body uses energy."],
    [String.raw`\bcostal cartilages?\b`, "Costal cartilage", "Flexible cartilage that joins the ribs to the breastbone, letting the chest expand when you breathe."],
    [String.raw`\bvertebral discs?\b`, "Vertebral discs", "Soft cushions between the bones of the spine. They absorb shocks and let the back bend."],
    [String.raw`\bligaments?\b`, "Ligament", "A ligament is a strong band of tissue that connects bones to other bones."],
    [String.raw`\bthorax\b`, "Thorax (rib cage and spine)", "The bones of the chest: ribs, breastbone and spine. They protect the heart and lungs."],
    [String.raw`\bbones?\b|\bskeleton\b`, "Skeleton", "The bones that support the body, protect the organs and let muscles move it."],
    [String.raw`\bliver\b`, "Liver", "The liver is the largest organ inside the body. It cleans the blood, stores energy and makes bile to digest fat."],
    [String.raw`\bkidneys?\b`, "Kidney", "The kidneys filter waste and extra water out of the blood to make urine."],
    [String.raw`\bdiaphragm\b`, "Diaphragm", "The diaphragm is a dome-shaped muscle under the lungs. When it tightens and flattens, air is pulled into the lungs."],
    [String.raw`\bbrain\b`, "Brain", "The brain is the body's control centre. It receives information from the senses and sends signals to the muscles."],
    [String.raw`\bred (blood )?cells\b|\berythrocytes?\b`, "Red blood cells", "Red blood cells carry oxygen from the lungs to the rest of the body using a protein called haemoglobin."],
    [String.raw`\b(text|textplus|text plus)\b`, "Text label", "Writing that is part of the model itself, added by its creator."],
];

// Single-piece models, and the fallback for pieces of a model that can't be identified.
// (pattern on the model title, name, description) in priority order.
const WHOLE = [
    [String.raw`capybara`, "Capybara figure", "A cartoon capybara holding a leaf. It is a fun figure rather than a science model, so it has no parts to label."],
    [String.raw`animal crossing|villager`, "Game character", "A character from a video game. Despite the word \"cells\" in its title, it is not a model of a cell."],
    [String.raw`poppy|doctor organs`, "Toy organs (game prop)", "A prop from a video game showing a liver and lungs with wires attached. It is not a medically accurate model."],
    [String.raw`mr\.? molecule`, "Cartoon molecule", "A cartoon character shaped like a molecule. It is for fun, not an accurate molecule."],
    [String.raw`cooling tower`, "Cooling tower", "Cooling towers release heat from a power plant's water into the air. The white cloud they make is water vapour, not smoke. (Game-style model.)"],
    [String.raw`atomic core`, "Reactor core (game model)", "A game-style model of a reactor. In a real nuclear reactor, splitting uranium atoms releases heat that boils water to make electricity."],
    [String.raw`nuclear power`, "Nuclear power plant", "A model of a nuclear power plant. Heat from splitting atoms boils water; the steam spins turbines that make electricity."],
    [String.raw`fossil|whale|excavation`, "Fossil whale dig site", "A Smithsonian 3D scan of a real dig site where fossil whale skeletons were found in the rock. Scans let scientists study a site after it has been dug up."],
    [String.raw`hemoglobin|haemoglobin`, "Haemoglobin", "Haemoglobin is the protein in red blood cells that carries oxygen. It has four chains, and each holds an iron atom that grabs one oxygen molecule."],
    [String.raw`red blood|erythrocyte`, "Red blood cells", "Red blood cells are disc-shaped cells that carry oxygen around the body. They have no nucleus, which leaves more room for haemoglobin."],
    [String.raw`smooth muscle`, "Smooth muscle cell", "Smooth muscle cells are long, pointed cells with one nucleus. They line organs such as the stomach and blood vessels and work without you thinking about it."],
    [String.raw`cardiac muscle`, "Cardiac muscle cells", "Heart muscle cells are branched and joined end to end so the whole heart squeezes together. They never get tired like other muscles."],
    [String.raw`skeletal muscle`, "Skeletal muscle fibre", "Skeletal muscle cells are very long fibres with many nuclei. They pull on bones to move the body."],
    [String.raw`epithelial|epidermal`, "Skin (epithelial) cell", "Epithelial cells cover the body and line its organs. Skin cells fit tightly together to make a protective barrier."],
    [String.raw`plant cell`, "Plant cell", "A plant cell has a cell wall, a large central vacuole and chloroplasts, as well as a nucleus and the other organelles that animal cells have."],
    [String.raw`human cell|eukaryotic`, "Human cell", "A human cell is an animal cell: it has a nucleus, mitochondria and other organelles inside a flexible membrane, but no cell wall or chloroplasts."],
    [String.raw`animal cell|\bcell\b`, "Animal cell", "An animal cell has a nucleus, mitochondria and other organelles inside a flexible cell membrane. Unlike a plant cell, it has no cell wall or chloroplasts."],
    [String.raw`heart in thorax|thorax`, "Heart in the chest", "The heart sits in the middle of the chest between the lungs, protected by the rib cage."],
    [String.raw`heart|cardiac|corazon`, "Human heart", "The heart is a muscle about the size of a fist with four chambers. It pumps blood to the lungs to pick up oxygen and then around the whole body."],
    [String.raw`kidney`, "Kidney", "The kidneys are two bean-shaped organs that filter waste and extra water out of the blood to make urine."],
    [String.raw`liver`, "Liver", "The liver is the largest organ inside the body. It cleans the blood, stores energy and makes bile to help digest fat."],
    [String.raw`brain`, "Human brain", "The brain controls the body. Its wrinkly outer layer, the cerebrum, handles thinking, memory and the senses."],
    [String.raw`diaphragm`, "Diaphragm", "The diaphragm is a dome-shaped muscle under the lungs. It flattens when you breathe in, pulling air into the lungs."],
    [String.raw`digestive`, "Digestive system", "The digestive system breaks food into nutrients the body can absorb. Food travels from the mouth through the stomach and intestines."],
    [String.raw`no organs|without organs`, "Human body (outer shape)", "The outside shape of the human body, without the organs inside."],
    [String.raw`organs`, "Human organs", "Organs are body parts made of different tissues working together, such as the heart, lungs, liver and stomach."],
    [String.raw`water.?cycle`, "Water cycle", "The water cycle is how water moves around Earth: it evaporates, condenses into clouds, falls as rain or snow, and flows back to the sea."],
    [String.raw`leaf`, "Leaf", "A leaf is where a plant makes its food by photosynthesis, using sunlight, water and carbon dioxide."],
    [String.raw`jupiter`, "Jupiter", "Jupiter is the largest planet, a gas giant more than 11 times wider than Earth. Its Great Red Spot is a giant storm."],
    [String.raw`\bearth\b`, "Earth", "Earth is the third planet from the Sun and the only place we know has life. About 71% of its surface is water."],
    [String.raw`solar|orrery|planet`, "Solar system", "The solar system is the Sun and everything that orbits it: eight planets, dwarf planets, moons, asteroids and comets."],
    [String.raw`adenine`, "Adenine molecule", "Adenine is one of the four bases in DNA (A, T, C and G). It always pairs with thymine (T)."],
    [String.raw`glucose`, "Glucose molecule", "Glucose (C6H12O6) is the sugar that cells use for energy. Plants make it by photosynthesis."],
    [String.raw`sucrose`, "Sucrose molecule", "Sucrose is table sugar, made of one glucose and one fructose joined together."],
    [String.raw`dopamine`, "Dopamine molecule", "Dopamine is a chemical messenger in the brain linked to movement, motivation and reward."],
    [String.raw`serotonin`, "Serotonin molecule", "Serotonin is a chemical messenger that helps control mood, sleep and digestion."],
    [String.raw`cortisol`, "Cortisol molecule", "Cortisol is a hormone made when the body is stressed. It raises blood sugar to give quick energy."],
    [String.raw`oxygen molecule`, "Oxygen molecule (O2)", "Two oxygen atoms joined by a double bond. This is the oxygen we breathe."],
    [String.raw`water molecule|h2o`, "Water molecule (H2O)", "One oxygen atom bonded to two hydrogen atoms in a bent shape. That bend makes water slightly charged at each end."],
    [String.raw`diamond`, "Diamond structure", "In diamond every carbon atom is bonded to four others in a strong 3D network. That makes diamond the hardest natural material."],
    [String.raw`graphite|co2`, "CO2 in graphite", "Carbon dioxide molecules sticking to layers of graphite. Graphite is carbon arranged in flat sheets of hexagons."],
    [String.raw`molecular orbital`, "Molecular orbital diagram", "A diagram showing how atoms' electron orbitals combine into molecular orbitals when a bond forms."],
    [String.raw`sp3d2`, "sp3d2 hybrid orbitals", "Six hybrid orbitals pointing to the corners of an octahedron, as in sulfur hexafluoride (SF6)."],
    [String.raw`sp3d3`, "sp3d3 hybrid orbitals", "Seven hybrid orbitals in a pentagonal bipyramid shape, as in iodine heptafluoride (IF7)."],
    [String.raw`sp3d`, "sp3d hybrid orbitals", "Five hybrid orbitals in a trigonal bipyramid shape, as in phosphorus pentachloride (PCl5)."],
    [String.raw`sp3`, "sp3 hybrid orbitals", "Four hybrid orbitals pointing to the corners of a tetrahedron, 109.5 degrees apart, as in methane (CH4)."],
    [String.raw`sp2`, "sp2 hybrid orbitals", "Three hybrid orbitals in a flat triangle, 120 degrees apart, as in ethene."],
    [String.raw`\bsp\b`, "sp hybrid orbitals", "Two hybrid orbitals pointing in opposite directions, 180 degrees apart, as in carbon dioxide."],
    [String.raw`molecule`, "Molecule", "A molecule is a group of atoms held together by chemical bonds."],
    [String.raw`argon`, "Argon atom", "Argon has 18 protons, 22 neutrons and 18 electrons arranged in shells of 2, 8 and 8. Its full outer shell makes it unreactive."],
    [String.raw`nitrogen`, "Nitrogen atom", "Nitrogen has 7 protons, 7 neutrons and 7 electrons (2 in the first shell, 5 in the second)."],
    [String.raw`carbon`, "Carbon atom", "Carbon has 6 protons, 6 neutrons and 6 electrons (2 in the first shell, 4 in the second)."],
    [String.raw`atom|bohr`, "Atom", "An atom has a tiny nucleus of protons and neutrons with electrons moving around it. Everything is made of atoms."],
];

const DOMAINS = [
    ["atom", String.raw`\batom(?!ic (core|cooling))|bohr|argon|proton|electron|nucleon`],
    ["space", String.raw`solar|planet|orrery|jupiter|\bearth\b|saturn|moon`],
    ["cell", String.raw`cell|organelle|mitochond|golgi`],
];

// Name fragments that say nothing about the structure (software defaults, materials, colours).
const GENERIC = [...new Set(`
object objects mesh meshes sphere spheres cube cubes cylinder cylinders box torus plane planes circle line lines
icosphere geo geosphere uv roundcube bezier curve beziercurve cloner boole node nodes id material materials mat
default defaults defaultss defualt defaultmaterial root rootnode sketchfab model models gltf scene created group grp
text plus textplus pcube polysurface poly surface lambert phong phonge blinn tex texture textures zbrush placeable
lod sm mi shape geometry obj fbx stl wrl dae cleaner merger gles objcleanermaterialmergergles stlcleanermaterialmergergles
wrlcleanermaterialmergergles base main new copy untitled part piece pieces initialshadinggroup shading sg color colour
colors custom emission glass high low vertexcolor dummy null empty armature skeletal joint rootjoint collada visual
sketchup simple mm bp fma ambiente tinker op mesh head finished scan freeze rubber trim wires metal place holder
holder export final low high detay yuksek atomu tek cift and the of with without red blue green yellow white black grey
gray pink orange purple violet brown cyan magenta gold silver light dark rojo roja rojas azul azules verde amarillo
naranja gris grises celeste blanco negro piedra piedras interno top inside outside stuff whitestuff blood
`.split(/\s+/).filter(Boolean))].sort();

// Per-model rules, tested on the whole name path before the glossary. A name of None means
// "cannot be identified": the piece is listed as an unnamed piece.
const MODELS = {
    // Human cell (Spanish): human cells have no wall; the outer layer is the membrane.
    "sketchfab:cdabc716a88d41908d926109ede7aa4d": [
        [String.raw`\bpared celular\b`, "Cell membrane", "The cell membrane is a thin, flexible skin around the cell. It controls what goes in and out. (The model's creator called it a cell wall, but human cells don't have one.)"],
        [String.raw`\bparticulas 2\b|\bsphere 0\d+\b`, null, null],
    ],
    // Plant cell | Biology: the black glass disc is a display stand.
    "sketchfab:0640c7a14f41400fbdac382c7de1d776": [[String.raw`^disc\b`, null, null]],
    // plant cell (Spanish colour names only).
    "sketchfab:3a1b44f332314130af4816a7b1a8e64d": [[String.raw`^(main|outside|base|blue|red|amarillo|verde|azul|piedra)`, null, null]],
    // Heart in thorax: "Htc" is not a known structure name.
    "sketchfab:22ebd4abce9440639563807e72e5f8d1": [[String.raw`^htc\b`, null, null]],
    // Cardiac muscle: the white pieces carry the nucleus material but are not nuclei.
    "sketchfab:16e33d3b0be74b4c800cb7601fb51dd2": [
        [String.raw`\bwhite ?stuff\b`, null, null],
        [String.raw`\| main\b`, "Cardiac muscle cell", "A heart muscle cell. These branched cells join end to end so the heart squeezes as one."],
    ],
    "sketchfab:a491668e5891445e8e29d6ac4abf41bd": [
        [String.raw`\bred cells\b`, "Red blood cells", "Red blood cells carry oxygen to the muscle, which needs a lot of energy to contract."],
        [String.raw`\bblood outer\b`, "Blood vessel", "A blood vessel bringing blood to the muscle fibre."],
        [String.raw`\bmain inner\b`, "Muscle fibre (inside)", "The inside of the muscle fibre, packed with myofibrils: protein threads that slide past each other to shorten the muscle."],
        [String.raw`\| main\b`, "Muscle fibre", "A skeletal muscle cell: one very long fibre with many nuclei."],
        [String.raw`\bwhite ?stuff\b`, null, null],
    ],
    // Planets to scale: the rings share the node name "Saturn".
    "sketchfab:1d790c7e712f4500b417e9c13639e79f": [[String.raw`\| rings\b`, "Saturn's rings", "Saturn's rings are made of billions of pieces of ice and rock. They are very wide but mostly less than 1 km thick."]],
    // Solar System Custom: rings placed with Uranus, and an untextured sphere.
    "sketchfab:c4d55b801842497c9900c7dbcea1727c": [
        [String.raw`^circle \d+ neptune rings`, "Uranus's rings", "Uranus has 13 thin, dark rings. They were discovered in 1977."],
        [String.raw`^sphere 003\b|^sphere 011\b`, null, null],
        [String.raw`^sphere 008\b`, "Neptune", "Neptune is the eighth and farthest planet from the Sun. It is an ice giant with the fastest winds in the solar system."],
        [String.raw`^tube\b`, "Saturn's rings", "Saturn's rings are made of billions of pieces of ice and rock. They are very wide but mostly less than 1 km thick."],
    ],
    // Solar system (11 pieces all named "Sol" with no other information).
    "sketchfab:d3f058bbe20e4f70b2b52277ff8e109a": [[String.raw`^sol`, null, null]],
    // Particle atom: some pieces named "Proton" use the neutron material.
    "sketchfab:629a5e4d33a440dbaa77ccb990cba1e7": [[String.raw`\bneutron\b`, "Neutron", "A neutron is a particle in the nucleus with no electric charge. Neutrons help hold the nucleus together."]],
    // Bohr models built from spheres: the spheres in each orbital are electrons.
    "sketchfab:dc936a4810c548179dcea326598d7c27": [
        [String.raw`\bsphere[ \d]* \| s orbital\b`, "Electron (1s)", "An electron in the first shell (the 1s orbital). Carbon has 2 here."],
        [String.raw`\bsphere[ \d]* \| p orbital\b`, "Electron (2s/2p)", "An electron in the second shell. Carbon has 4 here, which is why it makes four bonds."],
        [String.raw`\bcarbonn?\b`, "Proton or neutron", "A particle in the nucleus. Carbon has 6 protons and 6 neutrons; this model draws them the same way."],
    ],
    "sketchfab:bb014bcf125a493ab6dccb15dee9f3ff": [
        [String.raw`\bsphere[ \d]* \| s orbital\b`, "Electron (1s)", "An electron in the first shell (the 1s orbital). Nitrogen has 2 here."],
        [String.raw`\bsphere[ \d]* \| p orbital\b`, "Electron (2s/2p)", "An electron in the second shell. Nitrogen has 5 here."],
        [String.raw`\bcarbonn?\b`, "Proton or neutron", "A particle in the nucleus. Nitrogen has 7 protons and 7 neutrons; this model draws them the same way."],
    ],
    "sketchfab:c1101f2d20c9460390ad072fc73ed3fa": [[String.raw`\bnucleon\b`, "Proton or neutron", "A particle in the nucleus: protons (positive) and neutrons (no charge) are drawn the same way here."]],
    // Russian atom model.
    "sketchfab:6a283d5b19c34e2b8fcfc6907b231aea": [
        [String.raw`\batom pink\b`, "Atom (outer surface)", "The outer edge of the atom. The electrons move inside this space, around the nucleus."],
        [String.raw`\belectrony? 1 ?ur\b`, "Electrons (shell 1)", "Electrons in the first shell, closest to the nucleus. It holds up to 2 electrons."],
        [String.raw`\belec[a-z]*rony? 2 ?ur\b`, "Electrons (shell 2)", "Electrons in the second shell. It holds up to 8 electrons."],
        [String.raw`\belec[a-z]*rony? 3 ?ur\b`, "Electrons (shell 3)", "Electrons in the third shell, the outermost one in this model."],
    ],
    // Russian water molecule: red sphere oxygen, blue spheres hydrogen.
    "sketchfab:27d7dd1eb523467e8570ee778d46877d": [
        [String.raw`\| sphere 0\d+ \d+ \|`, "Hydrogen atom", "A hydrogen atom (blue in this model). Water has two of them."],
        [String.raw`\| sphere \d+ \|`, "Oxygen atom", "The oxygen atom (red) in the middle of the water molecule."],
        [String.raw`\| cylinder\b`, "Chemical bond", "A covalent bond: oxygen and hydrogen sharing a pair of electrons."],
    ],
    "sketchfab:b3b508a8fde242ddb4d5baa8988ee090": [[String.raw`\bconnection\b`, "Chemical bond", "A covalent bond: oxygen and hydrogen sharing a pair of electrons."]],
    "sketchfab:6d32aac79c10471c98b57ca316c6f818": [[String.raw`^cube\b`, null, null]],
    // Toy organs: the wires are part of the game prop.
    "sketchfab:0cae435cf12d4d06ae849ef54b925159": [
        [String.raw`\bwires\b`, "Wires (game prop)", "Wires added to the toy organs in the game. They are not part of the body."],
        [String.raw`^sm doctor organs liver\b`, "Liver", "The liver is the largest organ inside the body. It cleans the blood, stores energy and makes bile to digest fat."],
        [String.raw`^sm doctor organs lungs\b`, "Lungs", "The lungs take oxygen from the air into the blood and remove carbon dioxide when you breathe out."],
    ],
    // Game character: its pieces (cloak, scarf, ...) are not science.
    "sketchfab:d470c8d7ccd34973bffb97265a384b4b": [[String.raw`.`, null, null]],
    "sketchfab:9b7dcf0c350c4038a5d32ef439dda5ef": [
        [String.raw`\bcore body\b`, "Reactor building", "The outer building that shields the reactor."],
        [String.raw`\bcore core\b`, "Reactor core", "Where the nuclear fuel sits. Splitting uranium atoms here gives off heat."],
        [String.raw`\bcore door\b`, "Door", "Entrance to the reactor building (game model)."],
        [String.raw`\bcore parts\b`, "Pipes and equipment", "Pipes and machinery around the reactor (game model)."],
    ],
    "sketchfab:7480a4f717854719b533b770efad7a23": [
        [String.raw`\btower body\b`, "Cooling tower", "The tall tower where hot water from the plant is cooled by air."],
        [String.raw`\btower foundation\b`, "Foundation", "The concrete base the tower stands on."],
    ],
};


const rules = (items) => items.map(([re, name, description, domains]) =>
  domains ? { re, name, description, domains } : { re, name, description });

const data = {
  version: 1,
  note: 'Generated by tools/build-part-labels.mjs. Edit that file, not this one.',
  generic: GENERIC,
  domains: DOMAINS.map(([domain, re]) => ({ domain, re })),
  glossary: rules(GLOSSARY),
  whole: rules(WHOLE),
  models: Object.fromEntries(Object.entries(MODELS).map(([k, v]) => [k, rules(v)])),
};
writeFileSync(new URL('../web/public/part_labels.json', import.meta.url), JSON.stringify(data, null, 1) + '\n');
console.log('wrote', GLOSSARY.length, 'glossary terms,', WHOLE.length, 'model titles,', Object.keys(MODELS).length, 'model rule sets');
