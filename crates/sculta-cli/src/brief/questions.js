// The 25 questions of `sculta brief`. The list is plain JSON, because a test in brief.rs reads it.
//
// Question: n, group, short (name in the summary), title, hint, multi (several answers), placeholder.
// Option: key, text, note (second line), rec (recommended), for (only this model type),
//   only (excludes the other answers), ask (what the own answer must say), colors (a preview).
// Some recommendations depend on other answers: see `recommend` in form.js, which uses the keys.
export default [
{"n":1,"group":"Project and purpose","short":"Project","title":"What is this model for?","options":[
  {"key":"a","text":"Galaxy Order","rec":true},
  {"key":"b","text":"Another Unity game"},
  {"key":"c","text":"Unreal or Godot game"},
  {"key":"d","text":"Web or app"},
  {"key":"e","text":"3D printing"},
  {"key":"f","text":"Trailer or promotion"},
  {"key":"g","text":"Portfolio"},
  {"key":"h","text":"Quick experiment"}
],"placeholder":"Example: a top-down survival game"},
{"n":2,"group":"Project and purpose","short":"Importance","title":"How important is the model?","hint":"This has the biggest effect on the detail budget.","options":[
  {"key":"a","text":"Main model","note":"Player character or held weapon"},
  {"key":"b","text":"Important","note":"Seen often and up close","rec":true},
  {"key":"e","text":"Interactive","note":"Picked up, opened or used"},
  {"key":"c","text":"Secondary","note":"Seen from a medium distance"},
  {"key":"d","text":"Background","note":"Fills the scene"},
  {"key":"f","text":"Showpiece","note":"The center of a render or cutscene"}
]},
{"n":3,"group":"Project and purpose","short":"Platform","title":"Where will it run?","multi":true,"options":[
  {"key":"a","text":"PC or home console","rec":true},
  {"key":"f","text":"Handheld console","note":"Switch, Steam Deck"},
  {"key":"b","text":"Phone or tablet"},
  {"key":"c","text":"PC VR"},
  {"key":"e","text":"Standalone VR","note":"Quest and similar"},
  {"key":"d","text":"Web browser"},
  {"key":"g","text":"Not real time","note":"Renders or printing only"}
]},
{"n":4,"group":"Project and purpose","short":"Camera","title":"How close does the camera get?","multi":true,"options":[
  {"key":"a","text":"First person","note":"Very close"},
  {"key":"b","text":"Third person","rec":true},
  {"key":"e","text":"Inspect or menu view","note":"Rotated up close"},
  {"key":"f","text":"Cutscene close-up"},
  {"key":"c","text":"Top-down or strategy"},
  {"key":"g","text":"Side view"},
  {"key":"d","text":"Far away only"}
]},
{"n":5,"group":"Project and purpose","short":"Copies","title":"How many appear at the same time?","hint":"More copies need a lighter model.","options":[
  {"key":"a","text":"Just 1"},
  {"key":"b","text":"2 to 10","rec":true},
  {"key":"c","text":"11 to 50"},
  {"key":"d","text":"51 to 200"},
  {"key":"e","text":"More than 200"}
]},

{"n":6,"group":"Shape and style","short":"Subject","title":"What is it, and what does it do?","hint":"Pick the closest match, then describe it in your own words.","options":[
  {"key":"i1","for":"item","text":"Handheld device"},
  {"key":"i2","for":"item","text":"Tool"},
  {"key":"i3","for":"item","text":"Crate or container"},
  {"key":"i4","for":"item","text":"Furniture"},
  {"key":"i5","for":"item","text":"Machine or control console"},
  {"key":"i6","for":"item","text":"Electronic component"},
  {"key":"i7","for":"item","text":"Ground vehicle"},
  {"key":"i8","for":"item","text":"Aircraft or spaceship"},
  {"key":"i9","for":"item","text":"Building or structure"},
  {"key":"i10","for":"item","text":"Cover or barrier"},
  {"key":"i11","for":"item","text":"Pickup or consumable"},
  {"key":"i12","for":"item","text":"Decoration"},
  {"key":"w1","for":"weapon","text":"Pistol"},
  {"key":"w2","for":"weapon","text":"Submachine gun"},
  {"key":"w3","for":"weapon","text":"Rifle"},
  {"key":"w4","for":"weapon","text":"Shotgun"},
  {"key":"w5","for":"weapon","text":"Sniper rifle"},
  {"key":"w6","for":"weapon","text":"Heavy gun or launcher"},
  {"key":"w7","for":"weapon","text":"Energy weapon"},
  {"key":"w8","for":"weapon","text":"Blade"},
  {"key":"w9","for":"weapon","text":"Blunt weapon"},
  {"key":"w10","for":"weapon","text":"Grenade or throwable"},
  {"key":"w11","for":"weapon","text":"Turret"},
  {"key":"w12","for":"weapon","text":"Scope or attachment"},
  {"key":"c1","for":"character","text":"Soldier"},
  {"key":"c2","for":"character","text":"Heavy armored soldier"},
  {"key":"c3","for":"character","text":"Officer or commander"},
  {"key":"c4","for":"character","text":"Pilot or engineer"},
  {"key":"c5","for":"character","text":"Medic"},
  {"key":"c6","for":"character","text":"Civilian"},
  {"key":"c7","for":"character","text":"Robot or droid"},
  {"key":"c8","for":"character","text":"Alien or creature"},
  {"key":"c9","for":"character","text":"Boss enemy"}
],"placeholder":"Example: a device soldiers hold to call in an air strike"},
{"n":7,"group":"Shape and style","short":"Reference","title":"What should the design follow?","multi":true,"options":[
  {"key":"a","text":"My reference images","note":"Add them at the top of this form"},
  {"key":"b","text":"One of our existing models","ask":"Which model?"},
  {"key":"d","text":"A real object","ask":"Which object?"},
  {"key":"e","text":"A game or film","ask":"Which game or film?"},
  {"key":"c","text":"No reference","note":"Claude designs it","rec":true,"only":true}
]},
{"n":8,"group":"Shape and style","short":"Style","title":"Which style?","options":[
  {"key":"a","text":"Realistic military sci-fi","rec":true},
  {"key":"e","text":"Clean futuristic"},
  {"key":"f","text":"Industrial and heavy"},
  {"key":"g","text":"Cyberpunk"},
  {"key":"h","text":"Retro sci-fi"},
  {"key":"i","text":"Modern realistic"},
  {"key":"j","text":"Post-apocalyptic"},
  {"key":"k","text":"Fantasy or medieval"},
  {"key":"b","text":"Stylized"},
  {"key":"l","text":"Cartoon"},
  {"key":"c","text":"Flat-color low poly"},
  {"key":"m","text":"Voxel or blocky"}
]},
{"n":9,"group":"Shape and style","short":"Size","title":"How big is it in real life?","hint":"Leave it empty and Claude picks a fitting size.","options":[
  {"key":"i1","for":"item","text":"Palm-sized","note":"Up to 10 cm"},
  {"key":"i2","for":"item","text":"One-handed","note":"10 to 30 cm"},
  {"key":"i3","for":"item","text":"Two-handed","note":"30 to 80 cm"},
  {"key":"i4","for":"item","text":"Furniture-sized","note":"80 cm to 3 m"},
  {"key":"i5","for":"item","text":"Car-sized","note":"3 to 6 m"},
  {"key":"i6","for":"item","text":"Truck or tank-sized","note":"6 to 12 m"},
  {"key":"i7","for":"item","text":"Building-sized","note":"More than 12 m"},
  {"key":"w1","for":"weapon","text":"Small","note":"Up to 30 cm"},
  {"key":"w2","for":"weapon","text":"Compact","note":"30 to 70 cm"},
  {"key":"w3","for":"weapon","text":"Full length","note":"70 to 110 cm"},
  {"key":"w4","for":"weapon","text":"Long","note":"110 to 150 cm"},
  {"key":"w5","for":"weapon","text":"Mounted","note":"More than 150 cm"},
  {"key":"c1","for":"character","text":"Small","note":"Under 1.5 m"},
  {"key":"c2","for":"character","text":"Average human","note":"About 1.8 m","rec":true},
  {"key":"c3","for":"character","text":"Tall or armored","note":"About 2 m"},
  {"key":"c4","for":"character","text":"Giant","note":"2.5 m or more"}
],"placeholder":"Example: 9 cm wide, 3.5 cm high"},
{"n":10,"group":"Shape and style","short":"Must and avoid","title":"What must the shape include or avoid?","multi":true,"options":[
  {"key":"i1","for":"item","text":"Include a handle or grip"},
  {"key":"i2","for":"item","text":"Include a screen"},
  {"key":"i3","for":"item","text":"Include buttons or dials"},
  {"key":"i4","for":"item","text":"Include an antenna"},
  {"key":"i5","for":"item","text":"Include vents or cooling fins"},
  {"key":"i6","for":"item","text":"Include cables or pipes"},
  {"key":"i7","for":"item","text":"Include feet or a stand"},
  {"key":"w1","for":"weapon","text":"Include a scope or sight"},
  {"key":"w2","for":"weapon","text":"Include a separate magazine"},
  {"key":"w3","for":"weapon","text":"Include a stock"},
  {"key":"w4","for":"weapon","text":"Include a foregrip"},
  {"key":"w5","for":"weapon","text":"Include a suppressor"},
  {"key":"w6","for":"weapon","text":"Include accessory rails"},
  {"key":"c1","for":"character","text":"Include a full helmet"},
  {"key":"c2","for":"character","text":"Include a visible face"},
  {"key":"c3","for":"character","text":"Include large shoulder armor"},
  {"key":"c4","for":"character","text":"Include a backpack"},
  {"key":"c5","for":"character","text":"Include belts and pouches"},
  {"key":"c6","for":"character","text":"Include a cape or cloth"},
  {"key":"s1","text":"Keep it symmetrical"},
  {"key":"s2","text":"Make it asymmetrical"},
  {"key":"s3","text":"Avoid thin, fragile parts"},
  {"key":"s4","text":"Avoid round, toy-like shapes"},
  {"key":"s5","text":"Avoid text and logos"}
],"placeholder":"Example: grips on both sides, no long antenna"},
{"n":11,"group":"Shape and style","short":"Detail","title":"How much surface detail?","options":[
  {"key":"d","text":"Minimal","note":"Basic shapes only"},
  {"key":"a","text":"Simple","note":"A few clear details"},
  {"key":"b","text":"Balanced","note":"Large calm surfaces, small detailed areas","rec":true},
  {"key":"c","text":"Detailed","note":"Panels, bolts and seams"},
  {"key":"e","text":"Very dense","note":"Detail on almost every surface"}
]},

{"n":12,"group":"Mesh and performance","short":"Polygon level","title":"Which polygon level?","options":[
  {"key":"a","text":"Low"},
  {"key":"b","text":"Medium"},
  {"key":"c","text":"High","rec":true},
  {"key":"d","text":"Hero or cinematic"}
]},
{"n":13,"group":"Mesh and performance","short":"Triangle limit","title":"Is there a strict triangle limit?","options":[
  {"key":"a","text":"No strict limit","note":"Follow the polygon level","rec":true},
  {"key":"b","text":"At most 500"},
  {"key":"c","text":"At most 1,500"},
  {"key":"d","text":"At most 5,000"},
  {"key":"e","text":"At most 10,000"},
  {"key":"f","text":"At most 25,000"},
  {"key":"g","text":"At most 50,000"},
  {"key":"h","text":"At most 100,000"}
],"placeholder":"Example: at most 8,000 triangles"},
{"n":14,"group":"Mesh and performance","short":"LOD versions","title":"How many LOD versions?","hint":"LODs are lighter versions shown at a distance.","options":[
  {"key":"a","text":"1","note":"Full detail only"},
  {"key":"b","text":"2","note":"Near and far"},
  {"key":"c","text":"3","note":"Near, medium and far"},
  {"key":"d","text":"4","note":"Smooth steps for close models"},
  {"key":"e","text":"5","note":"Very large scenes"}
]},
{"n":15,"group":"Mesh and performance","short":"Priority","title":"What matters most?","options":[
  {"key":"a","text":"Best look"},
  {"key":"d","text":"Mostly look"},
  {"key":"b","text":"Balanced","rec":true},
  {"key":"e","text":"Mostly performance"},
  {"key":"c","text":"Best performance"}
]},
{"n":16,"group":"Mesh and performance","short":"Collision","title":"Which collision shape?","hint":"An invisible simple shape that other objects hit.","options":[
  {"key":"a","text":"None"},
  {"key":"b","text":"Box or capsule","note":"Added in Unity","rec":true},
  {"key":"d","text":"Several simple boxes","note":"Added in Unity"},
  {"key":"c","text":"One simplified mesh","note":"Delivered as a separate part"},
  {"key":"e","text":"One mesh per moving part","note":"Delivered as separate parts"}
]},

{"n":17,"group":"Material and texture","short":"Colors","title":"Which colors?","hint":"Galaxy Order uses white, black and one accent color.","options":[
  {"key":"a","text":"White, black, blue","colors":["#f4f5f7","#17191d","#2f6fed"],"rec":true},
  {"key":"b","text":"Mostly black, blue","colors":["#17191d","#33373f","#2f6fed"]},
  {"key":"c","text":"White, black, red","colors":["#f4f5f7","#17191d","#d5302f"]},
  {"key":"d","text":"White, black, orange","colors":["#f4f5f7","#17191d","#f07f1b"]},
  {"key":"e","text":"White, black, green","colors":["#f4f5f7","#17191d","#2fa35a"]},
  {"key":"f","text":"White, black, gold","colors":["#f4f5f7","#17191d","#c99a2e"]},
  {"key":"g","text":"Gunmetal and steel","colors":["#3b4048","#737b86","#b4bac2"]},
  {"key":"h","text":"Olive and black","colors":["#5d6440","#383d29","#17191d"]},
  {"key":"i","text":"Desert tan and brown","colors":["#c8ad7f","#8d7048","#4a3a28"]},
  {"key":"j","text":"Bright and colorful","colors":["#e8433f","#f5c22b","#2fa8d8"]},
  {"key":"k","text":"Like my reference images"}
],"placeholder":"Example: white body, black parts, blue stripe"},
{"n":18,"group":"Material and texture","short":"Materials","title":"Which surface materials?","multi":true,"options":[
  {"key":"a","text":"Painted ceramic","rec":true},
  {"key":"f","text":"Painted metal"},
  {"key":"b","text":"Bare metal"},
  {"key":"g","text":"Brushed or polished metal"},
  {"key":"h","text":"Matte plastic"},
  {"key":"i","text":"Glossy plastic"},
  {"key":"j","text":"Rubber"},
  {"key":"k","text":"Carbon fiber"},
  {"key":"l","text":"Glass"},
  {"key":"c","text":"Fabric"},
  {"key":"m","text":"Leather"},
  {"key":"d","text":"Wood"},
  {"key":"n","text":"Stone or concrete"}
]},
{"n":19,"group":"Material and texture","short":"Wear","title":"How worn does it look?","options":[
  {"key":"a","text":"Brand new"},
  {"key":"b","text":"Lightly used"},
  {"key":"c","text":"Battle-worn","rec":true},
  {"key":"d","text":"Heavily damaged"},
  {"key":"e","text":"Old and rusty"},
  {"key":"f","text":"Dusty or muddy"}
]},
{"n":20,"group":"Material and texture","short":"Texture","title":"Which texture size?","hint":"Sculta sets colors and materials but does not paint textures. If you want a texture, write which image to use.","options":[
  {"key":"d","text":"No texture","note":"Material colors only","rec":true},
  {"key":"f","text":"UVs only","note":"You texture it later"},
  {"key":"e","text":"512 px"},
  {"key":"a","text":"1024 px"},
  {"key":"b","text":"2048 px"},
  {"key":"c","text":"4096 px"}
]},
{"n":21,"group":"Material and texture","short":"Glowing parts","title":"Which parts glow?","hint":"Choose “Nothing glows” if you add the effects in Unity.","multi":true,"options":[
  {"key":"a","text":"Nothing glows","rec":true,"only":true},
  {"key":"b","text":"Screen"},
  {"key":"c","text":"Buttons or status lights"},
  {"key":"d","text":"Light strips"},
  {"key":"e","text":"Energy core"},
  {"key":"f","text":"Lamps or headlights"},
  {"key":"g","text":"Vents or engines"},
  {"key":"h","for":"character","text":"Eyes or visor"},
  {"key":"i","for":"weapon","text":"Barrel or blade edge"},
  {"key":"j","for":"weapon","text":"Sight"}
],"placeholder":"Example: blue light strip on both sides"},

{"n":22,"group":"Movement and delivery","short":"Movement","title":"What needs to move?","hint":"Sculta does not build skeletons. The skeleton choices need Blender.","multi":true,"options":[
  {"key":"a","text":"Nothing moves","only":true},
  {"key":"b","text":"Separate moving parts","note":"Claude picks the parts"},
  {"key":"e","for":"item","text":"Door, lid or hatch"},
  {"key":"f","for":"item","text":"Buttons, levers or dials"},
  {"key":"g","for":"item","text":"Wheels or tracks"},
  {"key":"h","for":"item","text":"Fan, rotor or propeller"},
  {"key":"i","for":"weapon","text":"Trigger"},
  {"key":"j","for":"weapon","text":"Magazine"},
  {"key":"k","for":"weapon","text":"Slide or bolt"},
  {"key":"l","for":"weapon","text":"Folding stock"},
  {"key":"m","for":"character","text":"Head and limbs as separate parts"},
  {"key":"c","for":"character","text":"Unity Humanoid skeleton","note":"Needs Blender"},
  {"key":"d","text":"Custom skeleton","note":"Needs Blender"}
],"placeholder":"Example: the lid opens and the dial turns"},
{"n":23,"group":"Movement and delivery","short":"Animations","title":"Which animations and attachment points?","hint":"Animations need Blender.","multi":true,"options":[
  {"key":"a","text":"None","rec":true,"only":true},
  {"key":"c","text":"Hand grip point"},
  {"key":"e","text":"Back or belt attachment point"},
  {"key":"f","for":"weapon","text":"Muzzle point"},
  {"key":"g","for":"weapon","text":"Sight and accessory points"},
  {"key":"h","for":"weapon","text":"Fire and reload animations"},
  {"key":"i","for":"character","text":"Weapon and item points"},
  {"key":"b","for":"character","text":"Idle, walk and run"},
  {"key":"j","for":"character","text":"Aim and shoot"},
  {"key":"k","for":"character","text":"Hit and death"},
  {"key":"l","for":"item","text":"Open and close animation"},
  {"key":"m","for":"item","text":"Idle or working loop"}
]},
{"n":24,"group":"Movement and delivery","short":"Files","title":"Which files do you want?","multi":true,"options":[
  {"key":"a","text":"FBX and one image","note":"For Unity","rec":true},
  {"key":"e","text":"GLB","note":"For Blender and the web"},
  {"key":"f","text":"STL or 3MF","note":"For 3D printing"},
  {"key":"g","text":"STEP","note":"For CAD"},
  {"key":"h","text":"OBJ"},
  {"key":"b","text":"More images","note":"Front, back and close-up"},
  {"key":"i","text":"Dimensioned drawing","note":"SVG"},
  {"key":"d","text":"Color variants"},
  {"key":"j","text":"Damaged variant"},
  {"key":"c","for":"character","text":"T-pose FBX"}
]},
{"n":25,"group":"Movement and delivery","short":"Later changes","title":"Will the design change later?","options":[
  {"key":"a","text":"No","note":"Final files only"},
  {"key":"b","text":"Maybe","note":"Keep the editable Sculta source","rec":true},
  {"key":"c","text":"Yes, show me alternatives","note":"Keep the source and make other designs"},
  {"key":"e","text":"Yes, make it easy to resize","note":"Keep the source with adjustable sizes"},
  {"key":"d","text":"Yes, I will edit in Blender","note":"Also deliver .blend, needs Blender"}
]}
]
