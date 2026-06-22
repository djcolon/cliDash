# Clidash

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.13.

## Sensor Dashboard Configuration

The dashboard reads sensor targets from [sensors.txt](sensors.txt)
at runtime.

- Add one sensor IP (or full URL) per line.
- Blank lines and lines starting with `#` are ignored.
- You can edit this file without recompiling the app.

Each sensor endpoint is queried over HTTP and expected to return JSON like:

```json
{"h":"climon_shop","t":30.91,"p":1013.47,"rh":44.71,"u":3865779}
```

- `h`: sensor identifier (the dashboard strips `climon_` for display)
- `t`: temperature in deg C
- `p`: pressure in hPa
- `rh`: humidity in percent
- `u`: uptime in seconds

While the dashboard is running, temperature and humidity history are stored in
memory and rendered in a live chart per sensor card.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
