{{- define "lightwell.labels" -}}
app.kubernetes.io/name: nexus-lightwell
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: nexus
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}
