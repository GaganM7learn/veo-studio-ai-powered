import { PromptTemplate } from "../types";

export interface CameraPreset {
  id: string;
  label: string;
  directive: string;
  description: string;
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: "cinematic_zoom",
    label: "Cinematic zoom",
    directive: "Smooth slow cinematic optical zoom toward the focal subject with shallow depth of field",
    description: "Gradual focal magnification isolating emotion or detail.",
  },
  {
    id: "dolly_in",
    label: "Dolly in",
    directive: "Smooth motorized dolly-in camera movement gliding steadily closer on 35mm anamorphic lens",
    description: "Physical forward camera push building dramatic tension.",
  },
  {
    id: "dolly_out",
    label: "Dolly out",
    directive: "Controlled dolly-out pull back revealing the surrounding environment and scale",
    description: "Pulls away from subject to reveal context.",
  },
  {
    id: "pan_left",
    label: "Pan left",
    directive: "Fluid tripod pan left across the wide frame following natural horizon momentum",
    description: "Horizontal camera sweep rotating toward the left.",
  },
  {
    id: "pan_right",
    label: "Pan right",
    directive: "Fluid tripod pan right revealing new environmental details across the scene",
    description: "Horizontal camera sweep rotating toward the right.",
  },
  {
    id: "tracking_shot",
    label: "Tracking shot",
    directive: "Dynamic Steadicam tracking shot moving parallel alongside the subject in continuous motion",
    description: "Follows moving subject through space seamlessly.",
  },
  {
    id: "crane_shot",
    label: "Crane shot",
    directive: "Sweeping high-angle crane shot rising smoothly upward from eye level into an elevated reveal",
    description: "Vertical jib elevation exposing grand composition.",
  },
  {
    id: "aerial_shot",
    label: "Aerial shot",
    directive: "Sweeping high-altitude aerial drone shot gliding smoothly above the landscape",
    description: "Elevated drone perspective capturing wide geography.",
  },
  {
    id: "handheld_camera",
    label: "Handheld camera",
    directive: "Intimate organic handheld camera movement with natural micro-sway and documentary immediacy",
    description: "Realistic human-operated camera urgency.",
  },
  {
    id: "static_camera",
    label: "Static camera",
    directive: "Locked-off static tripod camera framing with zero camera shake so subject motion drives the shot",
    description: "Fixed composition ideal for VFX, time-lapse, or dialogue.",
  },
];

export const PROMPT_CATEGORIES = [
  "Anime",
  "Cinematic films",
  "Realistic videos",
  "Fantasy",
  "Sci-fi",
  "Advertising",
  "Nature",
  "Horror",
  "Action",
  "Documentary",
] as const;

export const BUILT_IN_PROMPT_TEMPLATES: PromptTemplate[] = [
  // Anime
  {
    id: "tpl-anime-1",
    title: "Rainy Shibuya Crossing Sakuga",
    category: "Anime",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Tracking shot",
    prompt:
      "Hand-drawn modern theatrical anime style, a lone courier weaving past glowing neon reflections across a rain-soaked Tokyo crosswalk at midnight, expressive wind-blown coat folds, cinematic cel shading, volumetric rain streaks, soft lo-fi synth hum and rain hiss.",
    negative_prompt: "3d cg plastic, low framerate stutter, blurry lineart",
    is_builtin: true,
  },
  {
    id: "tpl-anime-2",
    title: "Shrine Torii Sunset Wind",
    category: "Anime",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Dolly in",
    prompt:
      "Lush painted anime background aesthetic, warm amber sunset rays filtering through vermilion torii gates atop a misty cedar mountain ridge, swirling cherry blossom petals drifting across the lens, distant temple bell chime and breeze.",
    negative_prompt: "flat lighting, distorted faces, text",
    is_builtin: true,
  },
  // Cinematic films
  {
    id: "tpl-cinema-1",
    title: "Noir Rain Diner Confrontation",
    category: "Cinematic films",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Dolly in",
    prompt:
      "35mm anamorphic cinema look, late-night glass diner booth bathed in emerald neon and warm tungsten pendant light, rain streaking down the window behind a pensive protagonist, subtle cigarette smoke curls, crisp film grain, muffled rain and refrigerator hum.",
    negative_prompt: "oversaturated, digital video look, harsh flash",
    is_builtin: true,
  },
  {
    id: "tpl-cinema-2",
    title: "Golden Hour Desert Horizon",
    category: "Cinematic films",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Crane shot",
    prompt:
      "Epic 65mm feature film cinematography, lone traveler walking along a windswept desert salt flat at magic hour, long dramatic shadows, warm lens flare, atmospheric heat shimmer, distant wind howl and crunching footsteps.",
    negative_prompt: "cartoon, shaky frame, artifacts",
    is_builtin: true,
  },
  // Realistic videos
  {
    id: "tpl-real-1",
    title: "Artisan Ceramic Studio Morning",
    category: "Realistic videos",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Cinematic zoom",
    prompt:
      "Photorealistic natural morning sunlight streaming through tall workshop windows onto hands shaping wet stoneware clay on a spinning pottery wheel, fine mist water droplets, realistic skin texture, soft wheel whir and quiet birdsong outside.",
    negative_prompt: "artificial glow, plastic skin, warped fingers",
    is_builtin: true,
  },
  {
    id: "tpl-real-2",
    title: "Street Espresso Barista Pour",
    category: "Realistic videos",
    mode: "text_to_video",
    aspect_ratio: "9:16",
    camera_preset: "Handheld camera",
    prompt:
      "Candid authentic vertical video, barista pouring silky latte art inside a bustling sunlit Milan espresso bar, steam rising off brass espresso machine, crisp natural audio of espresso steam wand and soft cafe chatter.",
    negative_prompt: "cgi, oversharpened, text overlay",
    is_builtin: true,
  },
  // Fantasy
  {
    id: "tpl-fantasy-1",
    title: "Ancient Library Floating Lanterns",
    category: "Fantasy",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Crane shot",
    prompt:
      "Vast gothic vaulted stone library filled with towering wooden bookshelves and hundreds of warm levitating brass lanterns drifting upward through dusty shafts of moonlight, swirling arcane dust motes, deep resonant ambient chime.",
    negative_prompt: "modern electronics, flat lighting, low detail",
    is_builtin: true,
  },
  {
    id: "tpl-fantasy-2",
    title: "Crystal Cavern Waterfall Reveal",
    category: "Fantasy",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Pan right",
    prompt:
      "Subterranean bioluminescent crystal cavern with cascading silver waterfall mist glowing turquoise and violet across wet basalt ledges, atmospheric depth, echoing water cascade and crystalline resonance.",
    negative_prompt: "cartoonish, low contrast, static water",
    is_builtin: true,
  },
  // Sci-fi
  {
    id: "tpl-scifi-1",
    title: "Orbital Ring Docking Approach",
    category: "Sci-fi",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Tracking shot",
    prompt:
      "Hard sci-fi cinematography, sleek white titanium shuttle gliding toward an enormous rotating orbital ring station silhouetted against a luminous blue planetary limb, crisp specular solar reflections, micro-thruster vapor puffs, subtle cabin telemetry clicks.",
    negative_prompt: "toy miniature, blurry stars, lens dirt",
    is_builtin: true,
  },
  {
    id: "tpl-scifi-2",
    title: "Cybernetic Greenhouse Lab",
    category: "Sci-fi",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Dolly in",
    prompt:
      "Near-future hydroponic glass dome suspended in rain-swept brutalist megacity, holographic botanical metrics hovering quietly beside vibrant ferns, cool cyan and warm grow-lamp contrast, soft rain on dome glass.",
    negative_prompt: "cluttered text, distorted plants, flicker",
    is_builtin: true,
  },
  // Advertising
  {
    id: "tpl-ad-1",
    title: "Luxury Chronograph Macro Reveal",
    category: "Advertising",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Cinematic zoom",
    prompt:
      "Ultra-clean commercial studio tabletop cinematography, brushed titanium mechanical watch resting on dark wet obsidian stone, moving overhead softbox specular sweep highlighting sapphire crystal and sweeping second hand, crisp mechanical tick.",
    negative_prompt: "dust, fingerprints, warped dial numbers, shaky",
    is_builtin: true,
  },
  {
    id: "tpl-ad-2",
    title: "Sparkling Citrus Bottle Splash",
    category: "Advertising",
    mode: "text_to_video",
    aspect_ratio: "9:16",
    camera_preset: "Static camera",
    prompt:
      "High-speed 1000fps commercial product shot, condensation-beaded frosted glass bottle framed against vivid amber sunset backlight as crystal-clear water splashes and fresh citrus mist arcs around it, crisp effervescent fizz.",
    negative_prompt: "warped bottle, muddy water, text labels",
    is_builtin: true,
  },
  // Nature
  {
    id: "tpl-nature-1",
    title: "Patagonian Glacier Dawn Sweep",
    category: "Nature",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Aerial shot",
    prompt:
      "Breathtaking natural history aerial shot gliding over fractured cobalt glacial ice crevasses and emerald alpine meltwater lakes as pink alpenglow lights jagged granite peaks, crisp icy wind atmosphere.",
    negative_prompt: "color banding, artificial HDR, blur",
    is_builtin: true,
  },
  {
    id: "tpl-nature-2",
    title: "Redwood Canopy Sunbeams",
    category: "Nature",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Pan left",
    prompt:
      "Ancient temperate rainforest floor at dawn, towering moss-draped redwoods pierced by golden volumetric sunbeams through drifting coastal fog, gentle fern sway, delicate forest birdsong and creek trickle.",
    negative_prompt: "overexposed sky, flickering leaves",
    is_builtin: true,
  },
  // Horror
  {
    id: "tpl-horror-1",
    title: "Flickering Corridor Footsteps",
    category: "Horror",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Dolly in",
    prompt:
      "Atmospheric psychological horror cinematography, long abandoned concrete hospital corridor lit by a single stuttering cool fluorescent bulb at the far end, subtle drifting dust, creeping shadow movement along peeling walls, tense low electrical buzz and distant metallic drip.",
    negative_prompt: "gore, campy monster, bright daylight",
    is_builtin: true,
  },
  {
    id: "tpl-horror-2",
    title: "Foggy Lighthouse Lantern Silhouette",
    category: "Horror",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Static camera",
    prompt:
      "Bleak storm-lashed coastal cliff at midnight wrapped in dense rolling sea fog, a lone weathered lighthouse beam cutting briefly across dark crashing surf and an empty wooden jetty, eerie foghorn echo and howling wind.",
    negative_prompt: "sunny sky, cartoon style",
    is_builtin: true,
  },
  // Action
  {
    id: "tpl-action-1",
    title: "Rooftop Parkour Rain Pursuit",
    category: "Action",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Tracking shot",
    prompt:
      "Adrenaline-fueled action cinema tracking shot racing beside an agile runner vaulting across rain-slicked brutalist rooftops at twilight, splashing puddles, dramatic sparks from distant elevated train tracks, heavy rhythmic breathing and rapid footsteps.",
    negative_prompt: "stiff movement, slow pacing, morphing limbs",
    is_builtin: true,
  },
  {
    id: "tpl-action-2",
    title: "Alpine Rally Hairpin Drift",
    category: "Action",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Pan right",
    prompt:
      "High-speed motorsport coverage of a matte-carbon rally car drifting tightly around a gravel mountain hairpin turn at dusk, glowing brake rotors, dramatic stone spray, turbo wastegate flutter and gravel roar.",
    negative_prompt: "static tires, toy car look",
    is_builtin: true,
  },
  // Documentary
  {
    id: "tpl-doc-1",
    title: "Marine Biologist Kelp Forest",
    category: "Documentary",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Tracking shot",
    prompt:
      "Naturalist underwater documentary footage gliding gently through towering Pacific giant kelp fronds illuminated by rippling surface sun rays, silver fish schooling peacefully past a diver's flashlight beam, muffled underwater bubble cadence.",
    negative_prompt: "murky noise, artificial neon colors",
    is_builtin: true,
  },
  {
    id: "tpl-doc-2",
    title: "Watchmaker Loupe Craftsmanship",
    category: "Documentary",
    mode: "text_to_video",
    aspect_ratio: "16:9",
    camera_preset: "Static camera",
    prompt:
      "Intimate observational documentary portrait inside a quiet Swiss watchmaking atelier, elderly craftsman peering through a brass eye loupe aligning microscopic golden balance gears with fine tweezers, soft north window light, gentle ticking.",
    negative_prompt: "shaky zoom, blurry hands",
    is_builtin: true,
  },
];

