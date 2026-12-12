"""All free theme recipes, one module per generation, plus app themes."""
from recipes import app, gen1, gen2, gen3, gen4, gen5, gen6

THEMES = {**gen1.THEMES, **gen2.THEMES, **gen3.THEMES, **gen4.THEMES, **gen5.THEMES,
          **gen6.THEMES, **app.THEMES}
