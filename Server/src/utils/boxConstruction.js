const CONSTRUCTION_TYPES = ['regular', 'die_cut'];
const JOINT_TYPES = ['stitched', 'glued', 'locking'];

function normalizeBoxConstruction(input = {}) {
  const constructionType = input.constructionType || 'regular';
  const jointType = input.jointType || (constructionType === 'die_cut' ? 'locking' : 'stitched');
  const dieReference = typeof input.dieReference === 'string' ? input.dieReference.trim() : '';
  if (!CONSTRUCTION_TYPES.includes(constructionType)) {
    throw Object.assign(new Error('Select Regular or Die-cut box construction.'), { statusCode: 400 });
  }
  if (!JOINT_TYPES.includes(jointType)) {
    throw Object.assign(new Error('Select Stitched, Glued or Locking joint type.'), { statusCode: 400 });
  }
  if (constructionType === 'die_cut' && !dieReference) {
    throw Object.assign(new Error('Enter the die reference for a die-cut box.'), { statusCode: 400 });
  }
  if (dieReference.length > 100) {
    throw Object.assign(new Error('Die reference must be 100 characters or fewer.'), { statusCode: 400 });
  }
  if (constructionType === 'regular' && jointType !== 'stitched') {
    throw Object.assign(new Error('Regular construction currently uses the stitched joint.'), { statusCode: 400 });
  }
  return { constructionType, jointType, dieReference: constructionType === 'die_cut' ? dieReference : '' };
}
module.exports = { CONSTRUCTION_TYPES, JOINT_TYPES, normalizeBoxConstruction };
