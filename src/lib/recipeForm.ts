import type { Ingredient } from './types'
import type { CategorizedRecipe } from './categories'

// Shapes + normalisation for the recipe editing form (src/components/RecipeForm).
// Kept out of the component file so all three save paths — review a fresh
// extraction, edit a saved recipe, write one by hand — normalise identically.

export type FormIngredient = { raw: string; section?: string | null }

export type RecipeFormValues = {
  title: string
  description: string
  servings: string
  prep: string
  cook: string
  ingredients: FormIngredient[]
  steps: string[]
  tags: string
  /** As stored: null = automatic (keyword-matched); a list = chosen. */
  categories: string[] | null
  categoriesComplete: boolean
  /** Only a form where the user actually touched the categories writes them.
   *  Every save used to write the list, which froze untouched recipes out of
   *  keyword matching - and saved new recipes as [], "in no category at all". */
  categoriesTouched: boolean
  /** Cover photo URL. Already uploaded by the time it lands here — the form
   *  holds a URL, never bytes, so saving is the same cheap write it always was. */
  imageUrl: string | null
  notes: string
}

export type CleanedRecipe = {
  title: string
  description: string | null
  servings: string | null
  prep_minutes: number | null
  cook_minutes: number | null
  ingredients: FormIngredient[]
  steps: string[]
  tags: string[]
  /** Present only when the user changed the categories; absent means "leave
   *  them as they are" (an update) or "automatic" (an insert's default). */
  categories?: string[] | null
  categories_complete?: boolean
  image_url: string | null
  notes: string | null
}

function numOrNull(v: string): number | null {
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : null
}

/** Form values -> the columns `recipe_recipes` expects. */
export function cleanValues(v: RecipeFormValues): CleanedRecipe {
  return {
    title: v.title.trim() || 'Untitled recipe',
    description: v.description.trim() || null,
    servings: v.servings.trim() || null,
    prep_minutes: numOrNull(v.prep),
    cook_minutes: numOrNull(v.cook),
    // The section travels WITH its row, so editing, adding, or deleting a line
    // can never scramble a multi-part recipe's Dressing/Salad grouping.
    ingredients: v.ingredients
      .map((i) => ({ ...i, raw: i.raw.trim() }))
      .filter((i) => i.raw)
      .map((i) => (i.section ? { raw: i.raw, section: i.section } : { raw: i.raw })),
    steps: v.steps.map((s) => s.trim()).filter(Boolean),
    tags: v.tags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean),
    ...(v.categoriesTouched
      ? { categories: v.categories, categories_complete: v.categories != null }
      : {}),
    image_url: v.imageUrl,
    notes: v.notes.trim() || null,
  }
}

/** The form's current state, shaped for recipeInCategory - so the picker shows
 *  exactly where the recipe will land once saved, updating as the title and
 *  ingredients are typed. */
export function formAsCategorized(v: RecipeFormValues): CategorizedRecipe {
  const c = cleanValues({ ...v, categoriesTouched: false })
  return {
    title: c.title,
    tags: c.tags,
    // The tiles match on what gets stored, and the form stores lines as typed.
    ingredients: c.ingredients.map((i) => ({ raw: i.raw })),
    categories: v.categories,
    categories_complete: v.categoriesComplete,
  }
}

export const emptyValues = (): RecipeFormValues => ({
  title: '',
  description: '',
  servings: '',
  prep: '',
  cook: '',
  ingredients: [{ raw: '' }],
  steps: [''],
  tags: '',
  categories: null,
  categoriesComplete: false,
  categoriesTouched: false,
  imageUrl: null,
  notes: '',
})

/** Prefill from a saved recipe (edit) or an extraction draft (review). */
export function valuesFrom(r: {
  title?: string | null
  description?: string | null
  servings?: string | null
  prep_minutes?: number | null
  cook_minutes?: number | null
  ingredients?: Ingredient[] | null
  steps?: string[] | null
  tags?: string[] | null
  categories?: string[] | null
  categories_complete?: boolean
  image_url?: string | null
  notes?: string | null
}): RecipeFormValues {
  const ings = (r.ingredients ?? []).map((i) => ({ raw: i.raw, section: i.section ?? null }))
  return {
    title: r.title ?? '',
    description: r.description ?? '',
    servings: r.servings ?? '',
    prep: r.prep_minutes?.toString() ?? '',
    cook: r.cook_minutes?.toString() ?? '',
    ingredients: ings.length ? ings : [{ raw: '' }],
    steps: r.steps?.length ? r.steps : [''],
    tags: (r.tags ?? []).join(', '),
    // Carried as stored. The picker resolves what this MEANS against the
    // user's current categories at render time, so a list written by 1.2
    // (built-ins only) still shows the recipe's custom categories correctly.
    categories: r.categories ?? null,
    categoriesComplete: r.categories_complete ?? false,
    categoriesTouched: false,
    imageUrl: r.image_url ?? null,
    notes: r.notes ?? '',
  }
}
