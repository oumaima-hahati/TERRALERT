"""Explicit watershed commands; no model call and no database mutation."""
import re
from .geoai_context import plain


def watershed_action(question):
    match = re.fullmatch(
        r'(?:please )?(put|add|show(?: me)?|display|activate|enable|turn on|open|'
        r'hide|disable|remove|turn off|affiche[rz]?|active[rz]?|'
        r'masque[rz]?|desactive[rz]?) (?:the |le |la |les )?'
        r'(?:watersheds?(?: boundaries| layer| overlay)?|'
        r'watershed boundaries layer|(?:couche (?:des?|du) )?bassins? versants?)'
        r'(?: on the map| in explore map| sur la carte| please)?', plain(question))
    if not match:
        return None
    return 'hide_layer' if match[1] in {'hide','disable','remove','turn off','masque','masquer','masquez','desactive','desactiver','desactivez'} else 'show_layer'
