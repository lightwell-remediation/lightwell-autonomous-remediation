.PHONY: install dev build preview lint typecheck clean help

install: ## Install dependencies
	npm install

dev: ## Start the dev server on :5174
	npx vite --port 5174 --strictPort

build: ## Type-check and build into dist/
	npm run build

preview: ## Serve the production build
	npm run preview

lint: ## Run ESLint
	npm run lint

typecheck: ## Type-check without emitting
	npx tsc -b --noEmit


clean: ## Remove build output and dependencies
	rm -rf dist node_modules

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-12s\033[0m %s\n", $$1, $$2}'
