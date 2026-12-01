.PHONY: install dev build preview lint typecheck budget clean help

install: ## Install dependencies
	npm install

dev: ## Start the dev server on :5173
	npm run dev

build: ## Type-check and build into dist/
	npm run build

preview: ## Serve the production build
	npm run preview

lint: ## Run ESLint
	npm run lint

typecheck: ## Type-check without emitting
	npx tsc -b --noEmit

budget: ## Print the autoplay budget — it must come to 300s
	@node -e "const s=require('fs').readFileSync('src/data/stages.ts','utf8'); \
	  const v=[...s.matchAll(/autoplaySeconds: (\d+)/g)].map(m=>+m[1]); \
	  const p0=+require('fs').readFileSync('src/hooks/useStageNavigation.ts','utf8').match(/PAGE_0_SECONDS = (\d+)/)[1]; \
	  const t=v.reduce((a,b)=>a+b,0)+p0; \
	  console.log('page 0:', p0+'s'); \
	  console.log('stages:', v.join(' + ')); \
	  console.log('total :', t+'s', t===300?'OK':'>>> not 300s <<<'); \
	  process.exit(t===300?0:1)"

clean: ## Remove build output and dependencies
	rm -rf dist node_modules

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-12s\033[0m %s\n", $$1, $$2}'
